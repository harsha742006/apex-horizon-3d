// System #12 — Unit Quaternion Rotations, Vector3, Matrix4 & Damped Chase Camera Math
// Gimbal-lock-free 3D chassis pitch/roll/yaw, crests, jumps, banking, and camera follow.

export const EPSILON = 1e-6;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(a, b, lambda, dt) {
  return lerp(a, b, 1 - Math.exp(-lambda * Math.max(0, dt)));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Vec3 utilities (plain [x, y, z] arrays or Float32Array for zero GC churn)
// ---------------------------------------------------------------------------
export function vec3(x = 0, y = 0, z = 0) {
  return [x, y, z];
}

export function vec3Copy(out, a) {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
}

export function vec3Add(out, a, b) {
  out[0] = a[0] + b[0];
  out[1] = a[1] + b[1];
  out[2] = a[2] + b[2];
  return out;
}

export function vec3Sub(out, a, b) {
  out[0] = a[0] - b[0];
  out[1] = a[1] - b[1];
  out[2] = a[2] - b[2];
  return out;
}

export function vec3Scale(out, a, s) {
  out[0] = a[0] * s;
  out[1] = a[1] * s;
  out[2] = a[2] * s;
  return out;
}

export function vec3Dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vec3Cross(out, a, b) {
  const ax = a[0], ay = a[1], az = a[2];
  const bx = b[0], by = b[1], bz = b[2];
  out[0] = ay * bz - az * by;
  out[1] = az * bx - ax * bz;
  out[2] = ax * by - ay * bx;
  return out;
}

export function vec3Length(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vec3Normalize(out, a) {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len > EPSILON) {
    const inv = 1 / len;
    out[0] = a[0] * inv;
    out[1] = a[1] * inv;
    out[2] = a[2] * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Quaternion utilities ([x, y, z, w], unit-length invariant)
// Right-handed Y-up coordinate system: +X right, +Y up, -Z forward.
// ---------------------------------------------------------------------------
export function quatIdentity(out = [0, 0, 0, 1]) {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 1;
  return out;
}

export function quatCopy(out, q) {
  out[0] = q[0];
  out[1] = q[1];
  out[2] = q[2];
  out[3] = q[3];
  return out;
}

export function quatLength(q) {
  return Math.hypot(q[0], q[1], q[2], q[3]);
}

export function quatNormalize(out, q) {
  const qx = Number.isFinite(q[0]) ? q[0] : 0;
  const qy = Number.isFinite(q[1]) ? q[1] : 0;
  const qz = Number.isFinite(q[2]) ? q[2] : 0;
  const qw = Number.isFinite(q[3]) ? q[3] : 1;
  const len = Math.hypot(qx, qy, qz, qw);
  if (len > EPSILON) {
    const inv = 1 / len;
    out[0] = qx * inv;
    out[1] = qy * inv;
    out[2] = qz * inv;
    out[3] = qw * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
  }
  return out;
}

export function quatConjugate(out, q) {
  out[0] = -q[0];
  out[1] = -q[1];
  out[2] = -q[2];
  out[3] = q[3];
  return out;
}

export function quatDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

export function quatFromAxisAngle(out, axis, angleRad) {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  const axLen = Math.hypot(axis[0], axis[1], axis[2]);
  if (axLen > EPSILON) {
    const inv = s / axLen;
    out[0] = axis[0] * inv;
    out[1] = axis[1] * inv;
    out[2] = axis[2] * inv;
    out[3] = Math.cos(half);
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
  }
  return quatNormalize(out, out);
}

export function quatMultiply(out, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

// Shortest-path spherical linear interpolation (handles antipodal double-cover).
export function quatSlerp(out, a, b, t) {
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let cosHalfTheta = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;

  if (cosHalfTheta < 0) {
    cosHalfTheta = -cosHalfTheta;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  const clampedT = clamp(t, 0, 1);
  if (cosHalfTheta > 0.9995) {
    out[0] = a[0] + clampedT * (bx - a[0]);
    out[1] = a[1] + clampedT * (by - a[1]);
    out[2] = a[2] + clampedT * (bz - a[2]);
    out[3] = a[3] + clampedT * (bw - a[3]);
    return quatNormalize(out, out);
  }

  const halfTheta = Math.acos(clamp(cosHalfTheta, -1, 1));
  const sinHalfTheta = Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
  const wA = Math.sin((1 - clampedT) * halfTheta) / sinHalfTheta;
  const wB = Math.sin(clampedT * halfTheta) / sinHalfTheta;

  out[0] = a[0] * wA + bx * wB;
  out[1] = a[1] * wA + by * wB;
  out[2] = a[2] * wA + bz * wB;
  out[3] = a[3] * wA + bw * wB;
  return quatNormalize(out, out);
}

// Build quaternion from chassis Euler angles (YXZ order: yaw, pitch, roll).
// Positive yaw turns left (+CCW around +Y); positive pitch noses up; positive roll leans right.
export function quatFromYawPitchRoll(out, yaw, pitch, roll) {
  const qYaw = quatFromAxisAngle([0, 0, 0, 1], [0, 1, 0], yaw);
  const qPitch = quatFromAxisAngle([0, 0, 0, 1], [1, 0, 0], pitch);
  const qRoll = quatFromAxisAngle([0, 0, 0, 1], [0, 0, 1], -roll);
  const tmp = [0, 0, 0, 1];
  quatMultiply(tmp, qYaw, qPitch);
  quatMultiply(out, tmp, qRoll);
  return quatNormalize(out, out);
}

// Align local up vector to surface normal while keeping forward heading.
export function quatFromUpForward(out, upIn, forwardHint) {
  const up = vec3Normalize([0, 0, 0], upIn);
  const fwdProj = vec3Sub(
    [0, 0, 0],
    forwardHint,
    vec3Scale([0, 0, 0], up, vec3Dot(forwardHint, up))
  );
  let fwd = vec3Normalize([0, 0, 0], fwdProj);
  if (vec3Length(fwd) < EPSILON) {
    fwd = Math.abs(up[1]) < 0.99 ? [0, 1, 0] : [0, 0, -1];
  }
  const right = vec3Normalize([0, 0, 0], vec3Cross([0, 0, 0], fwd, up));
  const trueFwd = vec3Cross([0, 0, 0], up, right);

  // Basis columns: +X = right, +Y = up, +Z = -trueFwd (since -Z is forward)
  const m00 = right[0], m01 = up[0], m02 = -trueFwd[0];
  const m10 = right[1], m11 = up[1], m12 = -trueFwd[1];
  const m20 = right[2], m21 = up[2], m22 = -trueFwd[2];
  const trace = m00 + m11 + m22;

  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    out[3] = 0.25 * s;
    out[0] = (m21 - m12) / s;
    out[1] = (m02 - m20) / s;
    out[2] = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    out[3] = (m21 - m12) / s;
    out[0] = 0.25 * s;
    out[1] = (m01 + m10) / s;
    out[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    out[3] = (m02 - m20) / s;
    out[0] = (m01 + m10) / s;
    out[1] = 0.25 * s;
    out[2] = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    out[3] = (m10 - m01) / s;
    out[0] = (m02 + m20) / s;
    out[1] = (m12 + m21) / s;
    out[2] = 0.25 * s;
  }
  return quatNormalize(out, out);
}

// Integrate angular velocity vector [wx, wy, wz] (rad/s in world space) into unit quaternion.
export function quatIntegrateAngularVelocity(out, q, omega, dt) {
  const ox = omega[0], oy = omega[1], oz = omega[2];
  const speed = Math.hypot(ox, oy, oz);
  if (speed > EPSILON) {
    const dq = quatFromAxisAngle([0, 0, 0, 1], [ox / speed, oy / speed, oz / speed], speed * dt);
    quatMultiply(out, dq, q);
  } else {
    quatCopy(out, q);
  }
  return quatNormalize(out, out);
}

export function quatRotateVec3(out, q, v) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const vx = v[0], vy = v[1], vz = v[2];
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;

  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

// Extract orthonormal basis vectors from quaternion (right: +X, up: +Y, forward: -Z).
export function quatBasis(q) {
  return {
    right: quatRotateVec3([0, 0, 0], q, [1, 0, 0]),
    up: quatRotateVec3([0, 0, 0], q, [0, 1, 0]),
    forward: quatRotateVec3([0, 0, 0], q, [0, 0, -1]),
  };
}

export function quatToMat4(out, q, tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;

  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;

  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;

  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;

  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
  return out;
}

export function mat4Perspective(out, fovYRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1 / (near - far);
  out[0] = f / Math.max(0.001, aspect);
  out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
  return out;
}

export function mat4LookAt(out, eye, target, up = [0, 1, 0]) {
  const z = vec3Normalize([0, 0, 0], vec3Sub([0, 0, 0], eye, target));
  const x = vec3Normalize([0, 0, 0], vec3Cross([0, 0, 0], up, z));
  const y = vec3Cross([0, 0, 0], z, x);

  out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
  out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
  out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
  out[12] = -vec3Dot(x, eye);
  out[13] = -vec3Dot(y, eye);
  out[14] = -vec3Dot(z, eye);
  out[15] = 1;
  return out;
}

// Smooth damped quaternion chase camera state (zero gimbal lock over crests/banks).
export class ChaseCameraRig {
  constructor() {
    this.position = [0, 3.2, 8.0];
    this.target = [0, 1.0, 0];
    this.orientation = quatIdentity();
    this.fovDeg = 62;
  }

  snap(carPos, carQuat, mode = 'chase') {
    const basis = quatBasis(carQuat);
    if (mode === 'bumper') {
      this.position = [
        carPos[0] + basis.forward[0] * 1.9 + basis.up[0] * 0.58,
        carPos[1] + basis.forward[1] * 1.9 + basis.up[1] * 0.58,
        carPos[2] + basis.forward[2] * 1.9 + basis.up[2] * 0.58,
      ];
      this.target = [
        carPos[0] + basis.forward[0] * 25,
        carPos[1] + basis.forward[1] * 25 + 0.5,
        carPos[2] + basis.forward[2] * 25,
      ];
    } else if (mode === 'hood') {
      this.position = [
        carPos[0] + basis.forward[0] * 0.65 + basis.up[0] * 1.15,
        carPos[1] + basis.forward[1] * 0.65 + basis.up[1] * 1.15,
        carPos[2] + basis.forward[2] * 0.65 + basis.up[2] * 1.15,
      ];
      this.target = [
        carPos[0] + basis.forward[0] * 28,
        carPos[1] + basis.forward[1] * 28 + 0.7,
        carPos[2] + basis.forward[2] * 28,
      ];
    } else {
      this.position = [
        carPos[0] - basis.forward[0] * 6.8 + basis.up[0] * 2.55,
        carPos[1] - basis.forward[1] * 6.8 + basis.up[1] * 2.55,
        carPos[2] - basis.forward[2] * 6.8 + basis.up[2] * 2.55,
      ];
      this.target = [
        carPos[0] + basis.forward[0] * 8.5 + basis.up[0] * 1.0,
        carPos[1] + basis.forward[1] * 8.5 + basis.up[1] * 1.0,
        carPos[2] + basis.forward[2] * 8.5 + basis.up[2] * 1.0,
      ];
    }
    quatCopy(this.orientation, carQuat);
  }

  update(carPos, carQuat, speedKmh, nitroActive, mode, dt) {
    const rotAlpha = 1 - Math.exp(-(mode === 'chase' ? 6.5 : 16.0) * dt);
    quatSlerp(this.orientation, this.orientation, carQuat, rotAlpha);
    const basis = quatBasis(this.orientation);

    const speedRatio = clamp(speedKmh / 320, 0, 1.25);
    const desiredPos = [0, 0, 0];
    const desiredTarget = [0, 0, 0];

    if (mode === 'bumper') {
      desiredPos[0] = carPos[0] + basis.forward[0] * 2.0 + basis.up[0] * 0.62;
      desiredPos[1] = carPos[1] + basis.forward[1] * 2.0 + basis.up[1] * 0.62;
      desiredPos[2] = carPos[2] + basis.forward[2] * 2.0 + basis.up[2] * 0.62;
      desiredTarget[0] = carPos[0] + basis.forward[0] * 30;
      desiredTarget[1] = carPos[1] + basis.forward[1] * 30 + 0.55;
      desiredTarget[2] = carPos[2] + basis.forward[2] * 30;
    } else if (mode === 'hood') {
      desiredPos[0] = carPos[0] + basis.forward[0] * 0.55 + basis.up[0] * 1.18;
      desiredPos[1] = carPos[1] + basis.forward[1] * 0.55 + basis.up[1] * 1.18;
      desiredPos[2] = carPos[2] + basis.forward[2] * 0.55 + basis.up[2] * 1.18;
      desiredTarget[0] = carPos[0] + basis.forward[0] * 32;
      desiredTarget[1] = carPos[1] + basis.forward[1] * 32 + 0.85;
      desiredTarget[2] = carPos[2] + basis.forward[2] * 32;
    } else {
      const distBack = 6.5 + speedRatio * 1.25 + (nitroActive ? 0.65 : 0);
      const heightUp = 2.45 + speedRatio * 0.25;
      desiredPos[0] = carPos[0] - basis.forward[0] * distBack + basis.up[0] * heightUp;
      desiredPos[1] = carPos[1] - basis.forward[1] * distBack + basis.up[1] * heightUp;
      desiredPos[2] = carPos[2] - basis.forward[2] * distBack + basis.up[2] * heightUp;
      desiredTarget[0] = carPos[0] + basis.forward[0] * 9.0 + basis.up[0] * 1.0;
      desiredTarget[1] = carPos[1] + basis.forward[1] * 9.0 + basis.up[1] * 1.0;
      desiredTarget[2] = carPos[2] + basis.forward[2] * 9.0 + basis.up[2] * 1.0;
    }

    const posLambda = mode === 'chase' ? 9.5 : 24.0;
    for (let i = 0; i < 3; i++) {
      this.position[i] = damp(this.position[i], desiredPos[i], posLambda, dt);
      this.target[i] = damp(this.target[i], desiredTarget[i], posLambda + 3.0, dt);
    }
    const targetFov = 60 + speedRatio * 14 + (nitroActive ? 8 : 0);
    this.fovDeg = damp(this.fovDeg, targetFov, 5.5, dt);
    return this;
  }
}
