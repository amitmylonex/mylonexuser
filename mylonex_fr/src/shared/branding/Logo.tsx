import Link from "../components/SiteLink";
import LogoMark from "./LogoMark";
import Wordmark from "./Wordmark";

type LogoProps = {
    href?: string;
};

/**
 * Brand logo using the actual Mylonex logomark image.
 * Renders the symbol beside the wordmark.
 */
export default function Logo({ href = "/" }: LogoProps) {
    const content = (
        <div className="flex items-center gap-2.5">
            <LogoMark size={36} />
            <div className="leading-tight">
                <div className="font-heading text-lg font-bold tracking-tight text-ink"><Wordmark /></div>
            </div>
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
