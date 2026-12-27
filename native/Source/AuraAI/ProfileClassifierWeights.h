// Auto-Profile classifier weights.
// PLACEHOLDER: not trained (kClsTrained = false) -> ProfileClassifier::classify()
// returns -1 and the plugin keeps the manual profile selection.
// Train with tools/train_classifier.py (features.csv from tools/export_features);
// the script overwrites this header with trained weights and kClsTrained = true.
#pragma once
namespace aura::ai {

inline constexpr int kClsIn  = 2 * 40 + 6; // rho[40] + logE[40] + 6 global features
inline constexpr int kClsHid = 32;
inline constexpr int kClsOut = 3;          // 0 = Club, 1 = Pop, 2 = Organic

inline constexpr float kClsMean[kClsIn] = {};
inline constexpr float kClsIstd[kClsIn] = {};
inline constexpr float kClsW1[kClsIn * kClsHid] = {};
inline constexpr float kClsB1[kClsHid] = {};
inline constexpr float kClsW2[kClsHid * kClsOut] = {};
inline constexpr float kClsB2[kClsOut] = {};
inline constexpr bool  kClsTrained = false;

} // namespace aura::ai
