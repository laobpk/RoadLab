// Optional standalone read-only probe. No acquisition, device configuration,
// effect creation, recording, or output. Not linked to the web application.
#define DIRECTINPUT_VERSION 0x0800
#include <windows.h>
#include <dinput.h>
#include <iostream>
#include <string>

namespace {
struct Probe {
    IDirectInput8W* api{};
    unsigned devices = 0;
    unsigned failures = 0;
};
struct Features {
    bool constant = false;
    bool dynamic = false;
    bool duration = false;
    bool steering = false;
    unsigned axes = 0;
};
BOOL CALLBACK effect(const DIEFFECTINFOW* info, void* context) {
    if (IsEqualGUID(info->guid, GUID_ConstantForce)) {
        auto& f = *static_cast<Features*>(context);
        f.constant = true;
        f.dynamic = (info->dwDynamicParams & DIEP_TYPESPECIFICPARAMS) != 0;
        f.duration = (info->dwStaticParams & DIEP_DURATION) != 0;
    }
    return DIENUM_CONTINUE;
}
BOOL CALLBACK axis(const DIDEVICEOBJECTINSTANCEW* object, void* context) {
    if (object->dwType & DIDFT_FFACTUATOR) {
        auto& f = *static_cast<Features*>(context);
        ++f.axes;
        if (IsEqualGUID(object->guidType, GUID_XAxis)) f.steering = true;
    }
    return DIENUM_CONTINUE;
}
BOOL CALLBACK controller(const DIDEVICEINSTANCEW* info, void* context) {
    auto& probe = *static_cast<Probe*>(context);
    ++probe.devices;
    IDirectInputDevice8W* device = nullptr;
    const HRESULT opened = probe.api->CreateDevice(info->guidInstance, &device, nullptr);
    if (FAILED(opened)) {
        ++probe.failures;
        return DIENUM_CONTINUE;
    }
    DIDEVCAPS caps{};
    caps.dwSize = sizeof(caps);
    Features features;
    const HRESULT general = device->GetCapabilities(&caps);
    const HRESULT axes = device->EnumObjects(axis, &features, DIDFT_AXIS);
    const HRESULT effects = device->EnumEffects(effect, &features, DIEFT_CONSTANTFORCE);
    DIPROPDWORD identity{};
    identity.diph = {sizeof(identity), sizeof(DIPROPHEADER), 0, DIPH_DEVICE};
    const bool t300 = info->guidProduct.Data1 == MAKELONG(0x044f, 0xb66e) &&
        SUCCEEDED(device->GetProperty(DIPROP_VIDPID, &identity.diph)) &&
        identity.dwData == MAKELONG(0x044f, 0xb66e);
    device->Release();
    if (FAILED(general) || FAILED(axes) || FAILED(effects)) {
        ++probe.failures;
        return DIENUM_CONTINUE;
    }
    std::wcout << info->tszProductName << L" force_feedback=" << !!(caps.dwFlags & DIDC_FORCEFEEDBACK)
               << L" actuator_axes=" << features.axes << L" constant_force=" << features.constant
               << L" dynamic_parameters=" << features.dynamic << L" duration=" << features.duration
               << L" steering_x=" << features.steering << L" t300_b66e=" << t300 << L'\n';
    return DIENUM_CONTINUE;
}
}

int main(int argc, char** argv) {
    if (argc != 2 || std::string(argv[1]) != "--read-only") {
        std::cerr << "No device queried. Explicit option required: --read-only\n";
        return 2;
    }
    Probe probe;
    if (FAILED(DirectInput8Create(GetModuleHandleW(nullptr), DIRECTINPUT_VERSION, IID_IDirectInput8W,
            reinterpret_cast<void**>(&probe.api), nullptr))) {
        std::cerr << "DirectInput unavailable.\n";
        return 1;
    }
    const HRESULT status = probe.api->EnumDevices(DI8DEVCLASS_GAMECTRL, controller, &probe,
                                                  DIEDFL_ATTACHEDONLY | DIEDFL_FORCEFEEDBACK);
    probe.api->Release();
    std::wcout << L"controllers=" << probe.devices << L" unreadable=" << probe.failures << L'\n';
    return FAILED(status) || probe.failures ? 1 : 0;
}
