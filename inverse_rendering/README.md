# Inverse Rendering 3D 頭模管線（少林足球 3D）

本管線將電影劇照轉換為遊戲可直接載入的 `.glb` 3D 頭模，放進 `public/heads/<heroId>.glb` 後，遊戲會自動替換該角色的 3D 頭部（也可在選角畫面點「📥 匯入頭模 (.glb)」即時預覽）。

## 角色 ID 對照表
- `sing`：五師弟・阿星
- `ironhead`：大師兄・鐵頭功
- `wheel`：破壞王・阿銀（無敵風火輪）
- `thunder`：賭聖・電角神拳
- `ghost`：四師兄・鬼影手
- `mui`：太極・阿梅

## 方式 A：免 GPU 快速測試（劇照 3D 頭模投影）
把角色正面清晰劇照放到 `photos/sing.jpg`，執行：
```bash
python3 inverse_rendering/reconstruct_head.py --hero sing --input inverse_rendering/photos/sing.jpg --backend photo_proj
```
產出的 `public/heads/sing.glb` 會直接被 Three.js 載入套用。

## 方式 B：完整 Inverse Rendering（DECA / EMOCA / Hunyuan3D 2.0，需 NVIDIA GPU）
1. 在有 GPU 的機器執行 **DECA**（`demos/demo_reconstruct.py`）或 **Hunyuan3D 2.0**，從劇照反推高精 3D 頭模（`.obj` / `.glb`）與漫反射貼圖。
2. 用本腳本自動正規化原點、尺寸與朝向，匯出到 `public/heads/`：
```bash
python3 inverse_rendering/reconstruct_head.py --hero sing --input /path/to/deca_sing.obj --backend deca
```
