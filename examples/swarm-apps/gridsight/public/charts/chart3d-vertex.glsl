// GridSight 3D Chart Vertex Shader
// High precision for positions, medium for colors

precision highp float;

attribute vec3 aPosition;
attribute vec3 aNormal;
attribute float aValue;

uniform mat4 uModelViewProjection;
uniform mat4 uModelView;
uniform mat3 uNormalMatrix;
uniform vec3 uLightDirection;
uniform float uMinValue;
uniform float uMaxValue;

varying vec3 vNormal;
varying vec3 vPosition;
varying float vValue;
varying float vIntensity;

void main() {
  // Transform position
  vec4 mvPosition = uModelView * vec4(aPosition, 1.0);
  gl_Position = uModelViewProjection * vec4(aPosition, 1.0);
  
  // Pass world position for lighting
  vPosition = mvPosition.xyz;
  
  // Transform normal
  vNormal = normalize(uNormalMatrix * aNormal);
  
  // Pass value for color mapping
  vValue = aValue;
  
  // Compute lighting intensity (Lambertian)
  float diffuse = max(dot(vNormal, normalize(uLightDirection)), 0.0);
  vIntensity = 0.3 + 0.7 * diffuse;
}