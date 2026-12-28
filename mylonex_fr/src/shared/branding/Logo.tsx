import Link from "../components/SiteLink";
import LogoMark from "./LogoMark";
import Wordmark from "./Wordmark";

type LogoProps = {
    href?: string;
    compact?: boolean;
};

/**
 * Brand logo using the actual MyloNex logomark image.
 * Renders both the mark and wordmark (unless compact).
 */
export default function Logo({ href = "/", compact = false }: LogoProps) {
    const imgSize = compact ? 36 : 48;
    const content = (
        <div className="flex items-center gap-2.5">
            <LogoMark size={imgSize} alt={compact ? "MyloNex" : ""} />
            {!compact && (
                <div className="leading-tight">
                    <div className="font-heading text-lg font-bold tracking-tight text-ink"><Wordmark /></div>
                </div>
            )}
        </div>
    );

    if (!href) {
        return content;
    }

    return (
        <Link href={href} className="inline-flex items-center">
            {content}
        </Link>
    );
}
