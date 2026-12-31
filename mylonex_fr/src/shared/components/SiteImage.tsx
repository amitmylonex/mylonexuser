import type { ComponentProps, SyntheticEvent } from 'react';

type SiteImageProps = ComponentProps<'img'> & { fill?: boolean; priority?: boolean };

/** Site pictures are AVIF. Each has a WebP copy beside it for older browsers that cannot show AVIF. */
function showWebpCopy(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  const source = image.getAttribute('src') ?? '';
  if (/^\/images\/.*\.avif$/.test(source)) image.src = source.replace(/avif$/, 'webp');
}

export default function SiteImage({ fill, priority, style, loading, onError, ...props }: SiteImageProps) {
  return <img {...props}
    onError={event => { showWebpCopy(event); onError?.(event); }}
    loading={priority ? 'eager' : loading ?? 'lazy'}
    fetchPriority={priority ? 'high' : undefined}
    style={fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style}
  />;
}
