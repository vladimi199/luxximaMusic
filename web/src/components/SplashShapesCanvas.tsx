import { useEffect, useRef } from 'react';

/**
 * Полноэкранный спокойный фоновый halftone dot-matrix моушн для экрана загрузки:
 * плавное чередование и морфинг геометрических фигур (квадрат → треугольник → круг → крест)
 * из точек на тёмном чёрном фоне.
 */
export function SplashShapesCanvas(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = (): void => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    // Нормализованные SDF (в координатах [-1, 1] относительно масштаба фигуры)
    const sdSquare = (x: number, y: number): number => {
      const dx = Math.abs(x) - 0.62;
      const dy = Math.abs(y) - 0.62;
      return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
    };

    const sdTriangle = (x: number, y: number): number => {
      const k = Math.sqrt(3);
      let px = Math.abs(x) - 0.72;
      let py = y + 0.72 / k;
      if (px + k * py > 0) {
        const nx = (px - k * py) / 2;
        const ny = (-k * px - py) / 2;
        px = nx;
        py = ny;
      }
      px -= Math.min(Math.max(px, -1.44), 0);
      return -Math.hypot(px, py) * Math.sign(py);
    };

    const sdCircle = (x: number, y: number): number => Math.hypot(x, y) - 0.68;

    const sdCross = (x: number, y: number): number => {
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      const barH = Math.max(ax - 0.72, ay - 0.22);
      const barV = Math.max(ax - 0.22, ay - 0.72);
      return Math.min(barH, barV);
    };

    const shapes = [sdSquare, sdTriangle, sdCircle, sdCross];
    const smoothstep = (t: number): number => t * t * (3 - 2 * t);

    let rafId = 0;
    const start = performance.now();

    const render = (now: number): void => {
      const elapsed = (now - start) * 0.001;
      ctx.clearRect(0, 0, width, height);

      const step = 18;
      const cols = Math.ceil(width / step) + 1;
      const rows = Math.ceil(height / step) + 1;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const scale = Math.min(width, height) * 0.42;

      // Каждая фигура держится ~1.6с и мягко перетекает в следующую
      const cycle = elapsed * 0.42;
      const indexA = Math.floor(cycle) % shapes.length;
      const indexB = (indexA + 1) % shapes.length;
      const frac = cycle - Math.floor(cycle);
      const mix = frac < 0.55 ? 0 : smoothstep((frac - 0.55) / 0.45);

      const angle = elapsed * 0.16;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      ctx.fillStyle = '#e4e4e7';

      for (let row = 0; row < rows; row++) {
        const py = row * step + step * 0.5;
        for (let col = 0; col < cols; col++) {
          const px = col * step + step * 0.5;

          const dx = (px - cx) / scale;
          const dy = (py - cy) / scale;

          // Лёгкое вращение фигуры
          const rx = dx * cosA - dy * sinA;
          const ry = dx * sinA + dy * cosA;

          const dA = shapes[indexA](rx, ry);
          const dB = shapes[indexB](rx, ry);
          const d = dA * (1 - mix) + dB * mix;

          // Мягкое затухание: точки внутри фигуры крупнее, снаружи — еле заметный фон
          const wave = Math.sin(elapsed * 1.4 + col * 0.25 + row * 0.25) * 0.06;
          const inside = Math.max(0, Math.min(1, (-d + 0.22 + wave) / 0.42));

          const radius = 0.8 + inside * 2.4;
          const alpha = 0.035 + inside * 0.24;

          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return <canvas ref={canvasRef} className="splash-shapes-canvas" aria-hidden="true" />;
}
