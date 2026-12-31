import SiteImage from '../components/SiteImage';

/** The logo symbol without its lettering, for use beside the wordmark. `size` is its height. */
export default function LogoMark({ size, alt = '', className = '' }: {
  size: number;
  alt?: string;
  className?: string;
}) {
  return <SiteImage src="/images/mylonex-mark.svg" alt={alt} width={Math.round(size * 1.49)} height={size}
    className={`shrink-0 object-contain ${className}`} priority />;
}
