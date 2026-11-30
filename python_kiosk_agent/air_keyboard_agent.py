"""
PapoPay Kiosk & Wakala Real-Time Virtual Air-Keyboard (Python + OpenCV + MediaPipe)
-----------------------------------------------------------------------------------
Detects hand landmarks in real time, overlays a touchless PIN or QWERTY virtual
keyboard on the counter camera feed, detects index+thumb pinch presses, and streams
key events over WebSocket (ws://127.0.0.1:8765) directly to PapoPay Kiosk Terminal
and Wakala POS.
"""

import argparse
import asyncio
import json
import math
import threading
import time
from typing import Dict, List, Optional, Set, Tuple

import cv2
import mediapipe as mp
import numpy as np
import websockets

try:
    from pynput.keyboard import Controller as OSKeyboardController, Key as OSKey
    PYNPUT_AVAILABLE = True
except Exception:
    PYNPUT_AVAILABLE = False

CONNECTED_CLIENTS: Set[websockets.WebSocketServerProtocol] = set()
EVENT_LOOP: Optional[asyncio.AbstractEventLoop] = None

PIN_LAYOUT: List[List[str]] = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    ["DEL", "0", "OK"],
]

QWERTY_LAYOUT: List[List[str]] = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L", "DEL"],
    ["Z", "X", "C", "V", "B", "N", "M", "SPACE", "MODE", "OK"],
]


class KeyBox:
    def __init__(self, label: str, x1: int, y1: int, x2: int, y2: int):
        self.label = label
        self.x1 = x1
        self.y1 = y1
        self.x2 = x2
        self.y2 = y2

    def contains(self, x: int, y: int) -> bool:
        return self.x1 <= x <= self.x2 and self.y1 <= y <= self.y2


def build_key_boxes(frame_w: int, frame_h: int, mode: str) -> List[KeyBox]:
    layout = PIN_LAYOUT if mode == "pin" else QWERTY_LAYOUT
    boxes: List[KeyBox] = []

    top_margin = int(frame_h * 0.22)
    bottom_margin = int(frame_h * 0.90)
    avail_h = max(180, bottom_margin - top_margin)
    rows = len(layout)
    gap = 10

    if mode == "pin":
        board_w = min(int(frame_w * 0.58), 460)
        start_x = (frame_w - board_w) // 2
    else:
        board_w = int(frame_w * 0.92)
        start_x = (frame_w - board_w) // 2

    row_h = (avail_h - gap * (rows - 1)) // rows

    for r_idx, row in enumerate(layout):
        cols = len(row)
        col_w = (board_w - gap * (cols - 1)) // cols
        y1 = top_margin + r_idx * (row_h + gap)
        y2 = y1 + row_h
        for c_idx, label in enumerate(row):
            x1 = start_x + c_idx * (col_w + gap)
            x2 = x1 + col_w
            boxes.append(KeyBox(label, x1, y1, x2, y2))

    # Add quick mode switch button in top-right when in PIN mode
    if mode == "pin":
        boxes.append(KeyBox("MODE", frame_w - 140, 20, frame_w - 20, 68))
        boxes.append(KeyBox("CLEAR", frame_w - 270, 20, frame_w - 150, 68))

    return boxes


async def ws_handler(websocket: websockets.WebSocketServerProtocol):
    CONNECTED_CLIENTS.add(websocket)
    try:
        await websocket.send(json.dumps({
            "type": "agent_ready",
            "source": "python_cv",
            "timestamp": time.time(),
        }))
        async for raw_msg in websocket:
            try:
                data = json.loads(raw_msg)
                if data.get("type") == "ping":
                    await websocket.send(json.dumps({"type": "pong"}))
            except Exception:
                pass
    finally:
        CONNECTED_CLIENTS.discard(websocket)


def broadcast_key_event(key_label: str, mode: str, pinch_px: float):
    if EVENT_LOOP is None or not CONNECTED_CLIENTS:
        return
    payload = json.dumps({
        "type": "key",
        "key": key_label,
        "mode": mode,
        "pinchDistancePx": round(pinch_px, 1),
        "source": "python_cv",
        "timestamp": time.time(),
    })

    async def _send_all():
        dead = []
        for ws in list(CONNECTED_CLIENTS):
            try:
                await ws.send(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            CONNECTED_CLIENTS.discard(ws)

    asyncio.run_coroutine_threadsafe(_send_all(), EVENT_LOOP)


def start_ws_server(host: str, port: int):
    global EVENT_LOOP

    def _runner():
        global EVENT_LOOP
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        EVENT_LOOP = loop

        async def _serve():
            async with websockets.serve(ws_handler, host, port):
                print(f"[PapoPay Python Agent] WebSocket live on ws://{host}:{port}")
                await asyncio.Future()

        loop.run_until_complete(_serve())

    t = threading.Thread(target=_runner, daemon=True)
    t.start()


def type_to_os(keyboard_ctrl, key_label: str):
    if not keyboard_ctrl:
        return
    if key_label == "DEL":
        keyboard_ctrl.press(OSKey.backspace)
        keyboard_ctrl.release(OSKey.backspace)
    elif key_label == "SPACE":
        keyboard_ctrl.press(OSKey.space)
        keyboard_ctrl.release(OSKey.space)
    elif key_label == "OK":
        keyboard_ctrl.press(OSKey.enter)
        keyboard_ctrl.release(OSKey.enter)
    elif len(key_label) == 1:
        keyboard_ctrl.type(key_label)


def main():
    parser = argparse.ArgumentParser(description="PapoPay Real-Time Python Virtual Air-Keyboard")
    parser.add_argument("--camera", type=int, default=0, help="Webcam index (default: 0)")
    parser.add_argument("--host", type=str, default="127.0.0.1", help="WebSocket bind host")
    parser.add_argument("--port", type=int, default=8765, help="WebSocket port (default: 8765)")
    parser.add_argument("--mode", choices=["pin", "qwerty"], default="pin", help="Initial keypad layout")
    parser.add_argument("--os-type", action="store_true", help="Also send keys to active OS window")
    args = parser.parse_args()

    start_ws_server(args.host, args.port)
    os_kb = OSKeyboardController() if (args.os_type and PYNPUT_AVAILABLE) else None

    cap = cv2.VideoCapture(args.camera)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    mp_hands = mp.solutions.hands
    mp_draw = mp.solutions.drawing_utils
    hands = mp_hands.Hands(
        static_image_mode=False,
        max_num_hands=1,
        min_detection_confidence=0.72,
        min_tracking_confidence=0.68,
    )

    mode = args.mode
    typed_buffer = ""
    last_press_time = 0.0
    last_pressed_key = ""
    press_flash_until = 0.0
    pinch_active_prev = False

    print("[PapoPay Python Agent] Camera active. Press 'q' to exit.")

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                time.sleep(0.03)
                continue

            frame = cv2.flip(frame, 1)
            h, w, _ = frame.shape
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = hands.process(rgb)

            boxes = build_key_boxes(w, h, mode)
            hovered_key: Optional[KeyBox] = None
            index_pt: Optional[Tuple[int, int]] = None
            thumb_pt: Optional[Tuple[int, int]] = None
            pinch_dist = 999.0

            if results.multi_hand_landmarks:
                hand_lm = results.multi_hand_landmarks[0]
                mp_draw.draw_landmarks(frame, hand_lm, mp_hands.HAND_CONNECTIONS)

                lm8 = hand_lm.landmark[8]   # Index finger tip
                lm4 = hand_lm.landmark[4]   # Thumb tip
                lm0 = hand_lm.landmark[0]   # Wrist
                lm9 = hand_lm.landmark[9]   # Middle MCP (hand scale reference)

                index_pt = (int(lm8.x * w), int(lm8.y * h))
                thumb_pt = (int(lm4.x * w), int(lm4.y * h))
                wrist_pt = (int(lm0.x * w), int(lm0.y * h))
                mcp_pt = (int(lm9.x * w), int(lm9.y * h))

                hand_scale = max(45.0, math.hypot(mcp_pt[0] - wrist_pt[0], mcp_pt[1] - wrist_pt[1]))
                pinch_dist = math.hypot(index_pt[0] - thumb_pt[0], index_pt[1] - thumb_pt[1])
                pinch_threshold = hand_scale * 0.36
                is_pinching = pinch_dist < pinch_threshold

                for b in boxes:
                    if b.contains(index_pt[0], index_pt[1]):
                        hovered_key = b
                        break

                now = time.time()
                if hovered_key and is_pinching and not pinch_active_prev and (now - last_press_time) > 0.38:
                    key_lbl = hovered_key.label
                    last_press_time = now
                    last_pressed_key = key_lbl
                    press_flash_until = now + 0.25

                    if key_lbl == "MODE":
                        mode = "qwerty" if mode == "pin" else "pin"
                    elif key_lbl == "CLEAR":
                        typed_buffer = ""
                        broadcast_key_event("CLEAR", mode, pinch_dist)
                    elif key_lbl == "DEL":
                        typed_buffer = typed_buffer[:-1]
                        broadcast_key_event("BACKSPACE", mode, pinch_dist)
                        type_to_os(os_kb, "DEL")
                    elif key_lbl == "OK":
                        broadcast_key_event("ENTER", mode, pinch_dist)
                        type_to_os(os_kb, "OK")
                    elif key_lbl == "SPACE":
                        typed_buffer += " "
                        broadcast_key_event(" ", mode, pinch_dist)
                        type_to_os(os_kb, "SPACE")
                    else:
                        typed_buffer += key_lbl
                        broadcast_key_event(key_lbl, mode, pinch_dist)
                        type_to_os(os_kb, key_lbl)

                pinch_active_prev = is_pinching
            else:
                pinch_active_prev = False

            # Translucent keyboard overlay
            overlay = frame.copy()
            now = time.time()
            for b in boxes:
                is_hovered = hovered_key is b
                is_flashing = (last_pressed_key == b.label and now < press_flash_until)
                if is_flashing:
                    color = (16, 185, 129)
                    alpha = 0.72
                elif is_hovered:
                    color = (6, 182, 212)
                    alpha = 0.58
                elif b.label in ("OK",):
                    color = (5, 150, 105)
                    alpha = 0.45
                elif b.label in ("DEL", "CLEAR"):
                    color = (225, 29, 72)
                    alpha = 0.35
                else:
                    color = (15, 23, 42)
                    alpha = 0.48

                cv2.rectangle(overlay, (b.x1, b.y1), (b.x2, b.y2), color, -1)
                cv2.addWeighted(overlay, alpha, frame, 1 - alpha, 0, frame)
                overlay = frame.copy()
                border_col = (103, 232, 249) if is_hovered else (148, 163, 184)
                cv2.rectangle(frame, (b.x1, b.y1), (b.x2, b.y2), border_col, 2)

                font_scale = 0.9 if len(b.label) == 1 else 0.55
                text_size, _ = cv2.getTextSize(b.label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 2)
                tx = b.x1 + (b.x2 - b.x1 - text_size[0]) // 2
                ty = b.y1 + (b.y2 - b.y1 + text_size[1]) // 2
                cv2.putText(frame, b.label, (tx, ty), cv2.FONT_HERSHEY_SIMPLEX, font_scale, (255, 255, 255), 2)

            if index_pt:
                cv2.circle(frame, index_pt, 10, (34, 211, 238), -1)
            if thumb_pt and index_pt:
                line_col = (16, 185, 129) if pinch_active_prev else (245, 158, 11)
                cv2.line(frame, index_pt, thumb_pt, line_col, 2)

            # Top status bar
            cv2.rectangle(frame, (20, 20), (w - 290, 74), (10, 15, 30), -1)
            cv2.rectangle(frame, (20, 20), (w - 290, 74), (6, 182, 212), 1)
            masked = ("*" * len(typed_buffer)) if mode == "pin" else typed_buffer[-28:]
            cv2.putText(
                frame,
                f"PapoPay Air-Keyboard ({mode.upper()}) | Clients: {len(CONNECTED_CLIENTS)} | Input: {masked}",
                (34, 54),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.62,
                (224, 242, 254),
                2,
            )

            cv2.imshow("PapoPay Python Virtual Air-Keyboard", frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
