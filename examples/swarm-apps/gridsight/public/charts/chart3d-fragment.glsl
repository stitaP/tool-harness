// GridSight 3D Chart Fragment Shader
// Medium precision for colors

precision mediump float;

uniform vec3 uColorMin;
uniform vec3 uColorMax;
uniform float uMinValue;
uniform float uMaxValue;
uniform bool uUseLighting;

varying vec3 vNormal;
varying vec3 vPosition;
varying float vValue;
varying float vIntensity;

vec3 valueToColor(float value, float minVal, float maxVal, vec3 colorMin, vec3 colorMax) {
  float t = (value - minVal) / (maxVal - minVal);
  t = clamp(t, 0.0, 1.0);
  return mix(colorMin, colorMax, t);
}

void main() {
  vec3 color = valueToColor(vValue, uMinValue, uMaxValue, uColorMin, uColorMax);
  
  if (uUseLighting) {
    color *= vIntensity;
  }
  
  gl_FragColor = vec4(color, 1.0);
}