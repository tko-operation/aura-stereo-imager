// Raw float32 stereo WAV -> one CSV row of classifier features + label.
// Usage: ffmpeg -i track.wav -f f32le -ac 2 -ar 48000 track.f32
//        ./export_features track.f32 club >> features.csv
// Labels: club, pop, organic.
#include <cstdio>
#include <vector>
#include <fstream>
#include <iterator>
#include "../Source/AuraAI/FeatureExtractor.h"
#include "../Source/AuraAI/ProfileClassifier.h"

int main(int argc, char** argv) {
    if (argc < 3) { std::fprintf(stderr, "usage: %s in.f32 label\n", argv[0]); return 1; }
    std::ifstream in(argv[1], std::ios::binary);
    if (!in) { std::fprintf(stderr, "cannot open %s\n", argv[1]); return 1; }
    const std::vector<char> bytes((std::istreambuf_iterator<char>(in)), {});
    const size_t n = bytes.size() / (2 * sizeof(float));
    if (n < 4800) { std::fprintf(stderr, "input too short (expected f32le stereo @ 48 kHz)\n"); return 1; }
    const float* raw = reinterpret_cast<const float*>(bytes.data());
    std::vector<float> L(n), R(n);
    for (size_t i = 0; i < n; ++i) { L[i] = raw[2 * i]; R[i] = raw[2 * i + 1]; }
    aura::ai::Features f;
    if (!aura::ai::analyze(L.data(), R.data(), n, 48000.0, f)) {
        std::fprintf(stderr, "analysis failed\n");
        return 1;
    }
    std::array<float, aura::ai::kClsIn> x{};
    aura::ai::buildClassifierInput(f, x);
    for (float v : x) std::printf("%.6f,", double(v));
    std::printf("%s\n", argv[2]);
    return 0;
}
