import Link from "../components/SiteLink";
import Logo from "./Logo";

const buyerLinks = [
  { label: "Browse Fabrics", href: "/buyer/fabrics" },
  { label: "Post an RFQ", href: "/buyer/inquiries/new" },
  { label: "Track Inquiries", href: "/buyer/inquiries" },
  { label: "Buyer Dashboard", href: "/buyer/dashboard" },
];

const year = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      {/* Main Footer Links */}
      <div className="container-shell grid gap-10 py-12 lg:grid-cols-[1.3fr_1fr_1fr]">
        <div className="space-y-4">
          <Logo href="/" />
        </div>

        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">
            For Buyers
          </h4>
          <ul className="space-y-2 text-sm text-slate-600">
            {buyerLinks.map((link) => (
              <li key={link.label}>
                <Link href={link.href} className="hover:text-primary transition-colors">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3 text-sm text-slate-600">
          <h4 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">
            Contact
          </h4>
          <p className="text-xs text-slate-500">Phone: +91 97697 88099</p>
          <p className="text-xs text-slate-500">Email: hello@mylonex.com</p>
          <p className="max-w-xs text-xs leading-relaxed text-slate-500">
            2nd Floor, Lotus House, 33-A, New Marine Lines, Marine Lines, Mumbai, Maharashtra 400020
          </p>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-slate-100">
        <div className="container-shell flex flex-col items-center justify-between gap-3 py-6 text-xs text-slate-400 sm:flex-row">
          <span>© {year} Mylonex by Mylonex Textiles Pvt Ltd</span>
          <div className="flex gap-5">
            <Link href="/privacy-policy" className="hover:text-primary transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms-and-conditions" className="hover:text-primary transition-colors">
              Terms &amp; Conditions
            </Link>
            <Link href="/how-it-works" className="hover:text-primary transition-colors">
              How It Works
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
