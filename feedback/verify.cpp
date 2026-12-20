// Offline CSV verifier. Uses SDK structure definitions only, no DirectInput calls.
#define NOMINMAX
#define DIRECTINPUT_VERSION 0x0800
#include <windows.h>
#include <dinput.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>

static_assert(sizeof(DICONSTANTFORCE) == 4);
static_assert(sizeof(DIEFFECT) == (sizeof(void*) == 8 ? 80 : 56));

namespace {
constexpr char header[] =
    "source,t_s,align_nm,di_units,fl_load_n,fr_load_n,rl_load_n,rr_load_n,"
    "fl_util,fr_util,rl_util,rr_util,fl_road_mm,fr_road_mm,rl_road_mm,rr_road_mm";

// This object exists only on the stack. Its axis is a placeholder and its gain
// is deliberately zero. No pointer, capability or data is sent to a driver.
LONG inspect(double torque) {
    DWORD axis = DIJOFS_X;
    LONG direction = 1;
    DICONSTANTFORCE value{};
    value.lMagnitude = static_cast<LONG>(std::round(std::clamp(torque, -8., 8.) * 125.));
    DIEFFECT effect{};
    effect.dwSize = sizeof(effect);
    effect.dwFlags = DIEFF_CARTESIAN | DIEFF_OBJECTOFFSETS;
    effect.dwDuration = 30000;  // microseconds
    effect.dwGain = 0;
    effect.dwTriggerButton = DIEB_NOTRIGGER;
    effect.cAxes = 1;
    effect.rgdwAxes = &axis;
    effect.rglDirection = &direction;
    effect.cbTypeSpecificParams = sizeof(value);
    effect.lpvTypeSpecificParams = &value;
    const auto sample = static_cast<const DICONSTANTFORCE*>(effect.lpvTypeSpecificParams)->lMagnitude;
    if (std::abs(sample) > DI_FFNOMINALMAX / 10 || effect.dwGain || !effect.dwDuration)
        throw std::runtime_error("invalid preview bounds");
    return sample;
}

double number(const std::string& field) {
    char* end = nullptr;
    const double value = std::strtod(field.c_str(), &end);
    if (end == field.c_str() || end != field.c_str() + field.size() || !std::isfinite(value))
        throw std::runtime_error("non-numeric or non-finite field");
    return value;
}

void verify(std::istream& input) {
    std::string line, source;
    if (!std::getline(input, line) || line != header) throw std::runtime_error("bad CSV header");
    double start = 0, prev = -1, peak = 0;
    int count = 0, clipped = 0;
    while (std::getline(input, line)) {
        if (++count > 960 || line.size() > 2048) throw std::runtime_error("oversized capture");
        std::istringstream row(line);
        std::string field;
        std::getline(row, field, ',');
        if (field != "drive" && field != "bends" && field != "kerb" && field != "braking")
            throw std::runtime_error("unknown source");
        if (!source.empty() && source != field) throw std::runtime_error("mixed sources");
        source = field;
        std::array<double, 15> data{};
        for (double& item : data) {
            if (!std::getline(row, field, ',')) throw std::runtime_error("missing field");
            item = number(field);
        }
        if (!row.eof()) throw std::runtime_error("extra field");
        const double time = data[0], torque = data[1];
        if (count == 1) start = time;
        if (time < 0 || time <= prev || time - start > 8.00001)
            throw std::runtime_error("invalid time range or order");
        if (data[2] != inspect(torque)) throw std::runtime_error("magnitude mismatch");
        for (int i = 3; i < 11; ++i)
            if (data[i] < 0) throw std::runtime_error("negative load or utilization");
        peak = std::max(peak, std::abs(torque));
        clipped += std::abs(torque) > 8;
        prev = time;
    }
    if (count < 2 || input.bad()) throw std::runtime_error("incomplete capture");
    std::cout << "offline source=" << source << " samples=" << count << " seconds=" << prev-start
              << " peak_Nm=" << peak << " clipped=" << clipped << " gain=0\n";
}
}

int main(int argc, char** argv) {
    try {
        if (argc > 2) throw std::runtime_error("usage: verify.exe [capture.csv]");
        if (argc == 1) verify(std::cin);
        else {
            std::ifstream file(argv[1]);
            if (!file) throw std::runtime_error("cannot open capture");
            verify(file);
        }
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "Rejected: " << error.what() << '\n';
        return 1;
    }
}
