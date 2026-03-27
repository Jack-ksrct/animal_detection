import cv2
import numpy as np
import os
import tempfile
import base64
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.shortcuts import render
from inference import get_model

API_KEY = "mbuLIWa23pv6ZR9S6aI0"
PROJECT = "animal_detection-pztke"
VERSION = 1

# Load model once when server starts — not on every request
model = get_model(model_id=f"{PROJECT}/{VERSION}", api_key=API_KEY)


def home(request):
    return render(request, 'index.html')


@csrf_exempt
def detect_view(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'POST only'}, status=405)

    uploaded_file = request.FILES.get('file')
    if not uploaded_file:
        return JsonResponse({'error': 'No file uploaded'}, status=400)

    file_type = uploaded_file.content_type
    animals_dict = {}
    best_snapshot_frame = None
    best_snapshot_predictions = []

    if file_type.startswith('image/'):
        suffix = '.' + uploaded_file.name.split('.')[-1]
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            for chunk in uploaded_file.chunks():
                tmp.write(chunk)
            tmp_path = tmp.name

        try:
            frame = cv2.imread(tmp_path)
            if frame is None:
                return JsonResponse({'error': 'Could not read image.'}, status=400)

            frame_resized = cv2.resize(frame, (640, 640))
            frame_rgb = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2RGB)

            # Enhance contrast and brightness before inference
            frame_rgb = cv2.convertScaleAbs(frame_rgb, alpha=1.3, beta=10)

            results = model.infer(frame_rgb, confidence=0.20)
            predictions = results[0].predictions if results else []

            animals_dict = build_animals_dict(predictions)
            best_snapshot_frame = frame_resized
            best_snapshot_predictions = predictions
        finally:
            os.unlink(tmp_path)

    elif file_type.startswith('video/'):
        suffix = '.' + uploaded_file.name.split('.')[-1]
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            for chunk in uploaded_file.chunks():
                tmp.write(chunk)
            tmp_path = tmp.name

        try:
            cap = cv2.VideoCapture(tmp_path)
            if not cap.isOpened():
                return JsonResponse({'error': 'Could not open video.'}, status=400)

            frame_count = 0
            best_count = 0

            while True:
                ret, frame = cap.read()
                if not ret:
                    break

                frame_count += 1
                if frame_count % 10 != 0:  # sample every 10th frame
                    continue

                frame_resized = cv2.resize(frame, (640, 640))
                frame_rgb = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2RGB)

                # Enhance contrast and brightness before inference
                frame_rgb = cv2.convertScaleAbs(frame_rgb, alpha=1.3, beta=10)

                results = model.infer(frame_rgb, confidence=0.20)
                predictions = results[0].predictions if results else []

                # Add new species found in this frame
                for pred in predictions:
                    name = pred.class_name
                    if name not in animals_dict:
                        animals_dict[name] = {
                            'name': name,
                            'emoji': '🐾',
                            'confidence': round(pred.confidence, 2),
                            'count': 1
                        }
                    else:
                        # Update confidence if this frame gives a better score
                        if pred.confidence > animals_dict[name]['confidence']:
                            animals_dict[name]['confidence'] = round(pred.confidence, 2)

                # Count how many of the SAME species appear in THIS single frame
                # e.g. 3 tigers visible at once in one frame → count = 3
                frame_species_count = {}
                for pred in predictions:
                    name = pred.class_name
                    frame_species_count[name] = frame_species_count.get(name, 0) + 1

                # Update count only if this frame shows MORE of that species at once
                for name, cnt in frame_species_count.items():
                    if name in animals_dict and cnt > animals_dict[name]['count']:
                        animals_dict[name]['count'] = cnt

                # Pick snapshot from frame with MOST UNIQUE SPECIES visible together
                unique_species_this_frame = len(set(p.class_name for p in predictions))
                if unique_species_this_frame > best_count:
                    best_count = unique_species_this_frame
                    best_snapshot_frame = frame_resized.copy()
                    best_snapshot_predictions = predictions

            cap.release()
        finally:
            os.unlink(tmp_path)

    else:
        return JsonResponse({'error': 'Unsupported file type.'}, status=400)

    animals = list(animals_dict.values())

    # Draw bounding boxes on best snapshot frame and encode as base64
    snapshot_base64 = None
    if best_snapshot_frame is not None and best_snapshot_predictions:
        snapshot_base64 = draw_boxes_and_encode(best_snapshot_frame, best_snapshot_predictions)

    if animals:
        names = [a['name'] for a in animals]
        total = sum(a['count'] for a in animals)
        remarks = f"Detected {len(animals)} species: {', '.join(names)}. Total {total} animals spotted."
    else:
        remarks = "No animals detected. Try with a clearer image or video."

    return JsonResponse({
        'animals': animals,
        'remarks': remarks,
        'snapshot': snapshot_base64
    })


def build_animals_dict(predictions):
    """Build animals dict from predictions — supports multiple species per frame."""
    animals_dict = {}
    for pred in predictions:
        name = pred.class_name
        if name not in animals_dict:
            animals_dict[name] = {
                'name': name,
                'emoji': '🐾',
                'confidence': round(pred.confidence, 2),
                'count': 1
            }
        else:
            animals_dict[name]['count'] += 1
            if pred.confidence > animals_dict[name]['confidence']:
                animals_dict[name]['confidence'] = round(pred.confidence, 2)
    return animals_dict


def draw_boxes_and_encode(frame, predictions):
    """Draw bounding boxes with label and confidence on frame, return as base64 string."""
    annotated = frame.copy()

    for pred in predictions:
        x, y, w, h = int(pred.x), int(pred.y), int(pred.width), int(pred.height)
        x1, y1 = x - w // 2, y - h // 2
        x2, y2 = x + w // 2, y + h // 2

        # Clamp coordinates so boxes never go outside image boundaries
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(annotated.shape[1], x2), min(annotated.shape[0], y2)

        label = f"{pred.class_name} {pred.confidence:.0%}"

        # Draw bounding box
        cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 200, 100), 2)

        # Draw label background
        (text_w, text_h), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
        cv2.rectangle(annotated,
                      (x1, y1 - text_h - 10),
                      (x1 + text_w + 8, y1),
                      (0, 200, 100), -1)

        # Draw label text in black on the green background
        cv2.putText(annotated, label, (x1 + 4, y1 - 5),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)

    # Encode annotated frame to JPEG then to base64 string
    _, buffer = cv2.imencode('.jpg', annotated)
    return base64.b64encode(buffer).decode('utf-8')