# Changelog

## Unreleased

- For `sub_vision`'s gate-only rewrite: detections carry keypoints and a fitted pose instead of a task, bearings and a distance. Keypoints are drawn, and the label's range comes from the pose.
- 3D panel: `PropArray` and `DetectionArray` convert to `foxglove.SceneUpdate`, drawing each prop's estimated pose in `odom` and each frame's fit.
- The default image topic is `front_camera/image_raw/compressed`.

## 0.1.0

- Detections panel: a camera view with detections drawn on the frames they were computed from.
