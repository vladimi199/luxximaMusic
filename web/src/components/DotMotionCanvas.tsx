import { useEffect, useRef } from 'react';
import { useApp, usePlayer } from '../store';

export function DotMotionCanvas(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { settings } = useApp();
  const player = usePlayer();
  const playingRef = useRef(player.playing);
  const reduceMotionRef = useRef(settings.reduceMotion);

  playingRef.current = player.playing;
  reduceMotionRef.current = settings.reduceMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 340;
    const height = 190;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const step = 8;
    const cols = Math.floor(width / step);
    const rows = Math.floor(height / step);

    // Кэшируем цвет и буферы метаболов вне rAF, чтобы не аллоцировать объекты каждый кадр
    const dotColor = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#f4f4f5';
    const bx = new Float32Array(4);
    const by = new Float32Array(4);
    const br2 = new Float32Array(4);

    let rafId = 0;
    let time = 1.4;

    const render = (): void => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dotColor;

      if (!reduceMotionRef.current) {
        time += playingRef.current ? 0.022 : 0.011;
      }

      bx[0] = width * 0.42 + Math.cos(time * 0.9) * 44;
      by[0] = height * 0.48 + Math.sin(time * 1.1) * 26;
      const r0 = 58 + Math.sin(time * 1.4) * 6;
      br2[0] = r0 * r0;

      bx[1] = width * 0.62 + Math.sin(time * 0.75) * 48;
      by[1] = height * 0.44 + Math.cos(time * 0.95) * 28;
      const r1 = 48 + Math.cos(time * 1.2) * 5;
      br2[1] = r1 * r1;

      bx[2] = width * 0.52 + Math.cos(time * 1.25 + 1.8) * 52;
      by[2] = height * 0.62 + Math.sin(time * 0.85 + 0.7) * 24;
      br2[2] = 42 * 42;

      bx[3] = width * 0.78 + Math.sin(time * 1.1 + 2.4) * 22;
      by[3] = height * 0.36 + Math.cos(time * 1.3) * 22;
      br2[3] = 26 * 26;

      for (let row = 0; row < rows; row++) {
        const y = row * step + step * 0.5;
        for (let col = 0; col < cols; col++) {
          const x = col * step + step * 0.5;

          let field = 0;
          for (let i = 0; i < 4; i++) {
            const dx = x - bx[i];
            const dy = y - by[i];
            field += br2[i] / (dx * dx + dy * dy + 120);
          }

          if (field < 0.78) continue;

          const strength = Math.min(1, (field - 0.78) / 1.35);
          const radius = Math.max(0.55, strength * 3.15);
          ctx.globalAlpha = 0.14 + strength * 0.74;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      if (!reduceMotionRef.current) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [settings.theme, settings.accent, settings.reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      className="dot-motion-canvas"
      width={340}
      height={190}
      aria-hidden="true"
    />
  );
}
