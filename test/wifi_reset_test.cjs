const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

test('WiFi reset requests are guarded, processed once, and report failures', () => {
    const root = path.join(__dirname, '..');
    const source = fs.readFileSync(path.join(root, 'src', 'ConfigurationWebServer.cpp'), 'utf8').replace(/\r\n/g, '\n');
    const header = fs.readFileSync(path.join(root, 'src', 'ConfigurationWebServer.h'), 'utf8');
    const main = fs.readFileSync(path.join(root, 'src', 'main.cpp'), 'utf8').replace(/\r\n/g, '\n');
    const post = source.match(/server\.on\("\/api\/wifi\/reset", HTTP_POST, \[this, hasPreconfiguredWifi\]\(AsyncWebServerRequest\* request\) \{([\s\S]*?)\n    \}\);/);
    const get = source.match(/server\.on\("\/api\/wifi\/reset", HTTP_GET, \[this\]\(AsyncWebServerRequest\* request\) \{([\s\S]*?)\n    \}\);/);
    const take = header.match(/bool TakeWifiResetRequest\(\) \{([\s\S]*?)\n    \}/);
    const fail = header.match(/void WifiResetFailed\(\) \{([\s\S]*?)\n    \}/);
    const loop = main.match(/void loop\(\)\n\{\n(  if \(configServer\.TakeWifiResetRequest\(\)\) \{[\s\S]*?\n  \})/);
    assert.ok(post && get && take && fail && loop, 'Find the actual reset handlers and main-loop processing');
    assert.match(main, /configServer\.Initialise\(strlen\(preconfiguredWifiSsid\) > 0\)/);
    const harness = `
constexpr bool Equal(const char* a, const char* b) {
    while (*a && *a == *b) { ++a; ++b; }
    return *a == *b;
}
enum class WifiResetState { Idle, Requested, Processing, Failed };
struct Atomic {
    WifiResetState value = WifiResetState::Idle;
    constexpr WifiResetState load() const { return value; }
    constexpr void store(WifiResetState next) { value = next; }
    constexpr bool compare_exchange_strong(WifiResetState& expected, WifiResetState next) {
        if (value == expected) { value = next; return true; }
        expected = value; return false;
    }
};
struct Request {
    int status = 0;
    const char* message = "";
    constexpr void send(int code, const char*, const char* body) { status = code; message = body; }
};
struct Server {
    Atomic wifiResetState;
    constexpr bool TakeWifiResetRequest() {${take[1]}}
    constexpr void WifiResetFailed() {${fail[1]}}
    constexpr void post(Request* request, bool hasPreconfiguredWifi) {${post[1]}}
    constexpr void get(Request* request) {${get[1]}}
};
struct WifiManager {
    bool result = true;
    int erases = 0;
    constexpr bool erase() { ++erases; return result; }
};
struct Esp { int restarts = 0; constexpr void restart() { ++restarts; } };
struct Log { int errors = 0; constexpr void println(const char*) { ++errors; } };
struct Main {
    Server configServer;
    WifiManager wm;
    Esp ESP;
    Log Serial;
    int waited = 0;
    constexpr void delay(int value) { waited += value; }
    constexpr void loop() {
${loop[1]}
    }
};
constexpr bool Check() {
    Main m;
    Request r;
    m.configServer.post(&r, true);
    if (r.status != 409 || m.configServer.TakeWifiResetRequest()) return false;
    m.configServer.post(&r, false);
    if (r.status != 202) return false;
    m.configServer.post(&r, false);
    if (r.status != 409) return false;
    m.wm.result = false;
    m.loop();
    if (m.wm.erases != 1 || m.ESP.restarts != 0 || m.Serial.errors != 1 || m.waited < 1000) return false;
    m.configServer.get(&r);
    if (!Equal(r.message, "failed")) return false;
    m.loop();
    if (m.wm.erases != 1) return false;
    m.configServer.post(&r, false);
    if (r.status != 202) return false;
    m.configServer.get(&r);
    if (!Equal(r.message, "pending")) return false;
    m.wm.result = true;
    m.loop();
    return m.wm.erases == 2 && m.ESP.restarts == 1;
}
static_assert(Check(), "Reset only once per accepted request; reject hardcoded WiFi and expose failures");
`;
    const compiler = process.env.CXX || path.join(
        process.env.USERPROFILE, '.platformio', 'packages', 'toolchain-riscv32-esp',
        'bin', 'riscv32-esp-elf-g++.exe'
    );
    const result = spawnSync(compiler, [
        '-std=c++17', '-Wall', '-Wextra', '-Werror', '-x', 'c++', '-fsyntax-only', '-'
    ], { cwd: root, input: harness, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
});
