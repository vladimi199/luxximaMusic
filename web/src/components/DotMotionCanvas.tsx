import { useEffect, useRef } from 'react';
import { useApp, usePlayer } from '../store';

/**
 * Органическая точечная halftone-анимация (метаболы на сетке точек) для Главной.
 * Автоматически подстраивается под светлую/тёмную тему и пульсирует в такт воспроизведению.
 */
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

    let rafId = 0;
    let time = 1.4;

    const render = (): void => {
      const style = getComputedStyle(document.documentElement);
      const dotColor = style.getPropertyValue('--ink').trim() || '#f4f4f5';

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dotColor;

      const speed = playingRef.current ? 0.022 : 0.011;
      if (!reduceMotionRef.current) {
        time += speed;
      }

      // 4 плавно орбитирующих метабола образуют живое точечное облако
      const blobs = [
        {
          x: width * 0.42 + Math.cos(time * 0.9) * 44,
          y: height * 0.48 + Math.sin(time * 1.1) * 26,
          r: 58 + Math.sin(time * 1.4) * 6
        },
        {
          x: width * 0.62 + Math.sin(time * 0.75) * 48,
          y: height * 0.44 + Math.cos(time * 0.95) * 28,
          r: 48 + Math.cos(time * 1.2) * 5
        },
        {
          x: width * 0.52 + Math.cos(time * 1.25 + 1.8) * 52,
          y: height * 0.62 + Math.sin(time * 0.85 + 0.7) * 24,
          r: 42
        },
        {
          x: width * 0.78 + Math.sin(time * 1.1 + 2.4) * 22,
          y: height * 0.36 + Math.cos(time * 1.3) * 22,
          r: 26
        }
      ];

      for (let row = 0; row < rows; row++) {
        const y = row * step + step * 0.5;
        for (let col = 0; col < cols; col++) {
          const x = col * step + step * 0.5;

          let field = 0;
          for (let i = 0; i < blobs.length; i++) {
            const b = blobs[i];
            const dx = x - b.x;
            const dy = y - b.y;
            field += (b.r * b.r) / (dx * dx + dy * dy + 120);
          }

          if (field < 0.78) continue;

          // Мягкое затухание по краям облака и плавный размер точки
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
