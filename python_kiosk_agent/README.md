# PapoPay Real-Time Python Air-Keyboard Agent

Wakala na Kiosk PC/Raspberry Pi zinaweza kuendesha skripti hii ya Python (`OpenCV` + `MediaPipe Hands` + `WebSocket`) ili mteja aweze kuingiza PIN, kiasi cha pesa, au herufi hewani mbele ya kamera bila kugusa skrini.

## Usakinishaji (Mara Moja Tu)

```bash
cd python_kiosk_agent
pip install -r requirements.txt
```

## Kuwasha Agent ya Kamera

```bash
python air_keyboard_agent.py
```

### Chaguo za Ziada
- `--camera 0`: Chagua namba ya kamera (mfano `0` au `1`)
- `--port 8765`: Badili port ya WebSocket (`ws://127.0.0.1:8765`)
- `--mode pin`: Anza moja kwa moja kwenye kibodi ya namba (`pin` au `qwerty`)
- `--os-type`: Pia tuma vibonye moja kwa moja kwenye programu nyingine za kompyuta kupitia `pynput`

## Kuunganisha na PapoPay Kiosk / Wakala POS
1. Washa `python air_keyboard_agent.py` kwenye kompyuta ya kaunta.
2. Kwenye skrini ya **Wakala POS** au **Kiosk Terminal**, fungua **Air-Keyboard** kisha bofya **Unganisha Python Agent**.
3. Mteja akibana kidole cha shahada na dole gumba (Pinch) hewani juu ya herufi au namba, inaingia papohapo kwenye mfumo wa malipo.
