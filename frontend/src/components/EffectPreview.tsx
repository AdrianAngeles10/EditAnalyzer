import { useEffect, useRef } from 'react';

interface Props {
  src: string;
  poster: string;
  className?: string;
}

/** A silent looping preview. It only plays on screen, and stays still for reduced motion. */
export function EffectPreview({ src, poster, className }: Props) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) element.play().catch(() => undefined);
        else element.pause();
      },
      { threshold: 0.25 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [src]);

  return <video ref={video} className={className} src={src} poster={poster} muted loop playsInline preload="none" aria-hidden />;
}
