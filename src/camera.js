const Paper = (() => {
  const { PI, sin, cos, hypot, min, max, abs } = Math,
    rad = PI / 180;
  const { smooth, mul, add, sub, dot, cross } = Nets,
    stops = [0, 0.51, 0.8, 1];
  // Quaternion for the user's free rotation, composed after the guided camera.
  const identity = [1, 0, 0, 0];
  function compose([w, x, y, z], [a, b, c, d]) {
    const q = [
      w * a - x * b - y * c - z * d,
      w * b + x * a + y * d - z * c,
      w * c + y * a + z * b - x * d,
      w * d + z * a + x * c - y * b,
    ];
    return mul(q, 1 / hypot(...q));
  }
  function drag(q, dx, dy) {
    const arc = hypot(dx, dy);
    if (!arc) return q;
    const scale = sin(arc / 2) / arc;
    return compose([cos(arc / 2), dy * scale, dx * scale, 0], q);
  }
  function unwind(q, t) {
    const a = mul(q, q[0] < 0 ? -1 : 1);
    const mix = add(mul(a, 1 - t), mul(identity, t));
    return mul(mix, 1 / hypot(...mix));
  }
  function view(t, extra = identity, plan) {
    const turn = smooth(t, 0.5, 0.8),
      finish = smooth(t, 0.8, 1);
    const single = plan.depth === 1,
      star = plan.kind === "frustum";
    const adjust = star ? (plan.turn === 3 ? -90 : plan.turn * 90) : 0;
    const prism = plan.kind === "prism",
      tet = plan.kind === "tetra";
    const finalYaw = prism ? (plan.turn % 2 ? 79 : 11) : 45;
    const yaw =
      (16 * smooth(t, 0, 0.51) - 16 * turn + finalYaw * finish + adjust * smooth(t, 0, 0.65)) * rad;
    const endAngle = star
      ? min(32, (Math.atan(Math.tan(PI - plan.meta.angle) / Math.SQRT2) / rad) * 0.86)
      : tet
        ? 75
        : prism
          ? 42
          : 32;
    const tilt =
      (121 * smooth(t, 0, single ? 0.714 : 0.465) - 6 * turn + (endAngle - 25) * finish) * rad;
    const right = [cos(yaw), sin(yaw), 0];
    const up = [-sin(yaw) * cos(tilt), cos(yaw) * cos(tilt), -sin(tilt)];
    const towards = cross(right, up);
    const [w, ...v] = extra;
    return (world) => {
      const p = [dot(right, world), dot(up, world), dot(towards, world)];
      const twice = mul(cross(v, p), 2);
      return add(add(p, mul(twice, w)), cross(v, twice));
    };
  }
  function overlap(a, b) {
    let polygon = a.points;
    const winding = Math.sign(b.normal[2]);
    for (let i = 0; i < b.points.length && polygon.length; i++) {
      const [x, y] = b.points[i],
        [X, Y] = b.points[(i + 1) % b.points.length];
      const side = (p) => winding * ((X - x) * (p[1] - y) - (Y - y) * (p[0] - x));
      const next = [];
      let start = polygon[polygon.length - 1],
        s = side(start);
      for (const end of polygon) {
        const e = side(end);
        if (s < 0 !== e < 0) next.push(add(start, mul(sub(end, start), s / (s - e))));
        if (e >= 0) next.push(end);
        s = e;
        start = end;
      }
      polygon = next;
    }
    if (polygon.length < 3) return 0;
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
      const [x, y] = polygon[i],
        [X, Y] = polygon[(i + 1) % polygon.length];
      area += x * Y - X * y;
    }
    if (abs(area) < 1e-9) return 0;
    const p = mul(polygon.reduce(add), 1 / polygon.length);
    return dot(b.normal, sub(p, b.points[0])) / b.normal[2];
  }
  function sort(faces) {
    const queue = faces.filter((f) => abs(f.normal[2]) > 1e-7);
    const before = new Map(queue.map((f) => [f, new Set()]));
    for (let i = 0; i < queue.length; i++)
      for (let j = i + 1; j < queue.length; j++) {
        const a = queue[i],
          b = queue[j],
          d = overlap(a, b);
        if (d > 1e-8) before.get(a).add(b);
        if (d < -1e-8) before.get(b).add(a);
      }
    const result = [];
    while (queue.length) {
      let i = queue.findIndex((f) => before.get(f).size === 0);
      if (i < 0) i = 0;
      const f = queue.splice(i, 1)[0];
      result.push(f);
      for (const m of queue) before.get(m).delete(f);
    }
    return result;
  }
  return { sort, drag, unwind, view, identity, smooth, stops, dot };
})();
