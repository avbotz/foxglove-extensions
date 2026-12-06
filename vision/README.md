# AVBotz Vision

One Foxglove panel, **Detections**: a camera view with `sub_vision`'s detections drawn on the frames they were computed from. The extension also lets Foxglove's own **Image** panel draw them ([below](#in-the-image-panel)), and its **3D** panel draw where the props are ([below](#in-the-3d-panel)).

Set the image topic (`sensor_msgs/msg/Image` or `CompressedImage`; by default the front camera's JPEG copy, `/marlin_v3/front_camera/image_raw/compressed`) and the detections topic (`sub_vision_interfaces/msg/DetectionArray`, by default `/marlin_v3/vision/detections`). Frames and detections are paired by their header stamp, which `sub_vision` copies from the source frame, so a box is only ever drawn on the frame it belongs to, never on whatever frame happens to be latest. The footer shows the detector's latency on the frame shown (when its detections arrived, after the frame did), the number of detections, the frame rate and the frame's stamp.

## Which frames are shown

The detector runs slower than the camera, and skips frames when it is busy. Drawing every frame while the boxes exist only on some of them makes the boxes flicker at the detector's rate, so by default the panel shows **only the frames the detector processed**, each with its detections (including frames with none): the view runs at the detector's rate and the boxes are always current. *Frames shown: Every frame* shows the others too, bare, after they have waited *Wait for detections* (150 ms) for theirs.

Without any detections for *Detector timeout* (1 s), say with `sub_vision` not running, every frame is shown as it arrives, so the panel is also a plain camera view.

## Drawing

Each detection's best hypothesis gives its box a color (stable per class) and its label, `class score`, with the range in metres when `sub_vision` fitted its pose. Its keypoints scoring at least 0.5, the ones `sub_vision` uses, are drawn as dots. *Minimum score* hides detections below it, and *Labels* and *Line width* are in the settings. Raw images may be `rgb8`, `bgr8`, `rgba8`, `bgra8`, `mono8`, `mono16` or `32FC1` (the last two stretched over their range); compressed ones JPEG, PNG or WebP. Instance masks are not part of the message, so they are not drawn.

## In the Image panel

The extension converts `sub_vision_interfaces/msg/DetectionArray` to `foxglove.ImageAnnotations`, so any Image panel can draw the detections over its camera: turn the detections topic on under the panel's *Image annotations*, and *Sync timestamps* on to draw each set only on the frame it was computed from (without it, the latest detections go over the latest frame). Boxes, keypoints and labels are as above, unfiltered by score; there is no frame selection, so the boxes flicker at the detector's rate.

## In the 3D panel

The extension converts `sub_vision_interfaces/msg/PropArray` and `DetectionArray` to `foxglove.SceneUpdate`. Turn on `/marlin_v3/vision/props` and `/marlin_v3/vision/detections` in a 3D panel's *Topics* (the `autonomy` layout's map has both, and `teleop`'s *Map* tab):

- **`props`**: each prop where `sub_vision` estimates it, in `odom`. A known prop is drawn as its outline (the gate's posts, top bar and panels), with the role read off each panel; every prop gets an arrow along its x (the way through), its name and sightings, and its 2σ position uncertainty as an ellipsoid.
- **`detections`**: each frame's fit of the prop, placed from where the camera was at the frame's stamp, thinner and fainter. It shows how far single frames scatter around the estimate. Only the latest frame's fits are shown.

The outlines are in `src/scene.ts`, copied from `KEYPOINTS` in `sub_vision`'s `gate.py`: update both together.
