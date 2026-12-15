"""Marker u boji i rukom nacrtani kružić se uklone, otisnuti tekst ostane."""
import cv2
import numpy as np

from app.pipeline.annotations import clean_scan


def _page():
    rgb = np.full((600, 900, 3), 255, np.uint8)
    for i, y in enumerate(range(80, 560, 60)):           # obični retci teksta (za visinu slova)
        cv2.putText(rgb, f"Item {i} 10000{i}80 EUR", (40, y), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 2)
    cv2.rectangle(rgb, (520, 250), (760, 300), (110, 220, 135), -1)        # zeleni marker
    cv2.putText(rgb, "3,7400", (540, 288), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (60, 110, 60), 2)  # tekst ispod markera
    cv2.putText(rgb, "510", (620, 420), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 2)
    cv2.ellipse(rgb, (645, 410), (60, 38), 0, 0, 360, (40, 40, 40), 3)    # kružić oko količine
    return rgb


def test_marker_and_ring_removed_text_kept():
    rgb = _page()
    out = clean_scan(rgb)
    marker = (rgb[:, :, 1] == 220) & (rgb[:, :, 0] == 110)
    assert (out[marker] > 200).mean() > 0.95                  # marker postao bijel
    under = (rgb[:, :, 0] == 60) & (rgb[:, :, 1] == 110)
    assert (out[under] < 100).mean() > 0.8                    # tekst ispod markera postao crn kao ostali
    ring = np.zeros(rgb.shape[:2], np.uint8)
    cv2.ellipse(ring, (645, 410), (60, 38), 0, 0, 360, 1, 3)
    assert (out[ring == 1] > 200).mean() > 0.8                # kružić obrisan
    digits = (rgb[:, :, 0] == 0) & (np.arange(rgb.shape[0])[:, None] > 395) & (np.arange(rgb.shape[1])[None, :] > 600) \
        & (np.arange(rgb.shape[1])[None, :] < 690) & (np.arange(rgb.shape[0])[:, None] < 425)
    assert (out[digits] < 150).mean() > 0.9                   # broj u kružiću ostao
    text = rgb[:, :, 0] == 0
    assert (out[text & ~digits] < 150).mean() > 0.9           # ostali tekst netaknut
