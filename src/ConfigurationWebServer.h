#pragma once

#include <ESPAsyncWebServer.h>
#include <Preferences.h>
#include <atomic>

class ConfigurationWebServer {
private:
    enum class WifiResetState { Idle, Requested, Processing, Failed };
    AsyncWebServer server;
    Preferences prefs;
    std::atomic<bool> displayEnabled{true};
    std::atomic<uint8_t> displayBrightness{255};
    std::atomic<WifiResetState> wifiResetState{WifiResetState::Idle};

public:
    ConfigurationWebServer() : server(80), prefs() {}
    ConfigurationWebServer(int port) : server(port), prefs() {}

    void Initialise(bool hasPreconfiguredWifi);
    bool TakeWifiResetRequest() {
        auto expected = WifiResetState::Requested;
        return wifiResetState.compare_exchange_strong(expected, WifiResetState::Processing);
    }
    void WifiResetFailed() {
        wifiResetState.store(WifiResetState::Failed);
    }
    [[nodiscard]] const String GetStoredString(const char* key);
    [[nodiscard]] bool IsDisplayEnabled() const {
        return displayEnabled.load();
    }
    [[nodiscard]] uint8_t GetDisplayBrightness() const {
        return displayBrightness.load();
    }
};