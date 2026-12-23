// Optional RoadLab DirectInput 8 worker. One process per arm, no reacquisition.
// Standard input is a private pipe, never a file, localhost socket or console.
#define DIRECTINPUT_VERSION 0x0800
#define NOMINMAX
#include <windows.h>
#include <dinput.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>

namespace {
using Tick = std::uint64_t;
struct Frame { Tick sent, sequence; double nm; };
static_assert(sizeof(Frame) == 24);
constexpr DWORD durationUs = 60000;
constexpr Tick timeoutMs = 120;
constexpr int maxDI = 500;  // 5% of DirectInput nominal range, NOT measured motor torque.

struct Limit {
    double value = 0;
    Tick last, seq = 0;
    bool expired(Tick now) const { return now - last >= (seq ? timeoutMs : 1000); }
    bool take(Frame f, Tick now) {
        if (expired(now) || f.sequence != seq + 1 || f.sent > now || now - f.sent >= 60 ||
            !std::isfinite(f.nm) || std::abs(f.nm) > 14.01 || (!seq && f.nm != 0)) return false;
        const double goal = std::clamp(f.nm, -4., 4.) * (maxDI / 4.);
        // Never catch up a burst. Zero requests bypass the slew limit.
        const double step = 2.5 * std::min<Tick>(now - last, 32);
        value = goal == 0 ? 0 : value + std::clamp(goal - value, -step, step);
        last = now;
        seq = f.sequence;
        return true;
    }
};

struct Wheel {
    HWND window{}, owner{};
    IDirectInput8W* api{};
    IDirectInputDevice8W* device{};
    IDirectInputEffect* effect{};
    GUID id{};
    int count = 0;
    bool acquired = false;
    DWORD axis = DIJOFS_X;
    LONG direction = 0; // One Cartesian axis, sign carried by DICONSTANTFORCE.
    DICONSTANTFORCE force{};
    DIEFFECT desc{};
    ~Wheel() {
        if (effect) effect->Stop();
        if (acquired) device->SendForceFeedbackCommand(DISFFC_STOPALL);
        if (effect) { effect->Unload(); effect->Release(); }
        if (acquired) device->Unacquire();
        if (device) device->Release();
        if (api) api->Release();
        if (window) DestroyWindow(window);
    }
    static BOOL CALLBACK visit(const DIDEVICEINSTANCEW* info, void* context) {
        auto& wheel = *static_cast<Wheel*>(context);
        if (info->guidProduct.Data1 == MAKELONG(0x044f, 0xb66e)) {
            wheel.id = info->guidInstance;
            ++wheel.count;
        }
        return DIENUM_CONTINUE;
    }
    bool focused() const {
        return owner && GetForegroundWindow() == owner &&
            !(GetAsyncKeyState(VK_F8) & 0x8000) && !(GetAsyncKeyState(VK_ESCAPE) & 0x8000);
    }
    bool healthy(bool starting = false) {
        DIJOYSTATE2 state{};
        if (!focused() || FAILED(device->Poll()) ||
            FAILED(device->GetDeviceState(sizeof(state), &state))) return false;
        // DirectInput default absolute range is 0..65535. Refuse an off-center start.
        return state.lX >= 0 && state.lX <= 65535 && (!starting || std::abs(state.lX - 32768L) <= 1700);
    }
    bool open() {
        owner = GetForegroundWindow();
        HINSTANCE module = GetModuleHandleW(nullptr);
        window = CreateWindowExW(0, L"STATIC", L"RoadLab FFB", WS_POPUP, 0, 0, 0, 0,
                                 nullptr, nullptr, module, nullptr);
        if (!window || !focused() ||
            FAILED(DirectInput8Create(module, DIRECTINPUT_VERSION, IID_IDirectInput8W,
                                      reinterpret_cast<void**>(&api), nullptr)) ||
            FAILED(api->EnumDevices(DI8DEVCLASS_GAMECTRL, visit, this, DIEDFL_ATTACHEDONLY)) ||
            count != 1 || FAILED(api->CreateDevice(id, &device, nullptr))) return false;
        DIPROPDWORD identity{};
        identity.diph = {sizeof(identity), sizeof(DIPROPHEADER), 0, DIPH_DEVICE};
        DIDEVICEOBJECTINSTANCEW obj{};
        obj.dwSize = sizeof(obj);
        DIEFFECTINFOW info{};
        info.dwSize = sizeof(info);
        if (FAILED(device->GetProperty(DIPROP_VIDPID, &identity.diph)) ||
            identity.dwData != MAKELONG(0x044f, 0xb66e) ||
            FAILED(device->SetDataFormat(&c_dfDIJoystick2)) ||
            FAILED(device->GetObjectInfo(&obj, axis, DIPH_BYOFFSET)) ||
            !(obj.dwType & DIDFT_FFACTUATOR) || !IsEqualGUID(obj.guidType, GUID_XAxis) ||
            FAILED(device->GetEffectInfo(&info, GUID_ConstantForce)) ||
            !(info.dwStaticParams & DIEP_DURATION) ||
            FAILED(device->SetCooperativeLevel(window, DISCL_EXCLUSIVE | DISCL_BACKGROUND)) ||
            FAILED(device->Acquire())) return false;
        acquired = true;
        if (!healthy(true) || FAILED(device->SendForceFeedbackCommand(DISFFC_STOPALL))) return false;
        desc.dwSize = sizeof(desc);
        desc.dwFlags = DIEFF_CARTESIAN | DIEFF_OBJECTOFFSETS;
        desc.dwDuration = durationUs;
        desc.dwGain = DI_FFNOMINALMAX;
        desc.dwTriggerButton = DIEB_NOTRIGGER;
        desc.cAxes = 1;
        desc.rgdwAxes = &axis;
        desc.rglDirection = &direction;
        desc.cbTypeSpecificParams = sizeof(force);
        desc.lpvTypeSpecificParams = &force;
        return device->CreateEffect(GUID_ConstantForce, &desc, &effect, nullptr) == DI_OK && effect;
    }
    bool output(double value) {
        force.lMagnitude = std::clamp(std::lround(value), -long(maxDI), long(maxDI));
        if (!focused()) return false;
        if (!force.lMagnitude) return SUCCEEDED(effect->Stop());
        // Each NEW packet restarts a single finite effect, never INFINITE.
        HRESULT result = effect->SetParameters(&desc, DIEP_TYPESPECIFICPARAMS | DIEP_START);
        return result == DI_OK || result == DI_EFFECTRESTARTED;
    }
};

int run(bool dry) {
    HANDLE pipe = GetStdHandle(STD_INPUT_HANDLE);
    if (GetFileType(pipe) != FILE_TYPE_PIPE) return 2;
    Wheel wheel;
    if (!dry && !wheel.open()) return 3;
    Limit limit{0, GetTickCount64()};
    std::puts("READY");
    std::fflush(stdout);
    for (;;) {
        MSG msg{};
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT || msg.message == WM_CLOSE) return 4;
            DispatchMessageW(&msg);
        }
        if (limit.expired(GetTickCount64()) || (!dry && !wheel.healthy())) return 4;
        DWORD pending = 0, n = 0;
        if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &pending, nullptr)) return 0;
        if (!pending) { Sleep(2); continue; }
        if (pending % sizeof(Frame) || pending > 8 * sizeof(Frame)) return 5;
        while (pending) {
            Frame f{};
            if (!ReadFile(pipe, &f, sizeof(f), &n, nullptr) || n != sizeof(f)) return 5;
            if (!f.sequence) return 0;
            if (!limit.take(f, GetTickCount64())) return 5;
            pending -= sizeof(Frame);
        }
        if (!dry && !wheel.output(limit.value)) return 6;
        if (dry) { std::printf("%ld\n", std::lround(limit.value)); std::fflush(stdout); }
    }
}
}
int main(int argc, char** argv) {
    if (argc != 2) return 2;
    const std::string mode = argv[1];
    if (mode == "--dry-run") return run(true);
    if (mode == "--live-t300") return run(false);
    return 2;
}
