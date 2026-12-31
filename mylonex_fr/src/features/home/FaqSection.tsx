import Link from "../../shared/components/SiteLink";
import FadeIn from "./motion/FadeIn";
import "./styles/faq.css";

/** Keep these in step with the New RFQ form: required details, quote time and production timelines. */
const questions = [
  {
    question: "How do I request a quote for fabric?",
    answer: "Create a buyer account, open New RFQ and add each fabric as a line. You can type the details or paste your list in one go. Check the lines, add your delivery location and send.",
  },
  {
    question: "What details do I need to give?",
    answer: "Seven for each fabric: blend, GSM, weave, width, fabric state, quantity and production cycle. Extra details such as yarn count, construction, finish, target price or a reference photo help us find a closer match.",
  },
  {
    question: "How soon will I get a quote?",
    answer: "We aim to share quotes within 48 hours of your RFQ. Missing or unclear details may need a follow-up first.",
  },
  {
    question: "Can I see a sample before I order?",
    answer: "Yes. Samples can come from available stock or be developed to your requirement. You approve the sample first, and the purchase order follows.",
  },
  {
    question: "How long does production take?",
    answer: "Ready stock usually takes 5–10 days, running production 21–45 days and made to order 45–90 days. These are indicative timelines and depend on availability.",
  },
  {
    question: "Can I ask for several fabrics at once?",
    answer: "Yes. One RFQ can hold up to 200 fabric lines, each with its own details and quantity.",
  },
  {
    question: "Are my contact details shared with suppliers?",
    answer: "Your contact details are kept private from suppliers. Mylonex reviews their quotes before releasing them to you.",
  },
];

export default function FaqSection() {
  return (
    <section id="faq" className="faq-root py-24 sm:py-32" aria-labelledby="faq-title">
      <div className="container-shell mx-auto px-4 grid gap-10 lg:grid-cols-12 lg:gap-8">
        <FadeIn className="lg:col-span-4">
          <span className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--landing-accent)]">FAQ</span>
          <h2 id="faq-title" className="landing-hero-text text-3xl sm:text-4xl md:text-5xl text-[var(--landing-text-main)] leading-tight mt-4 mb-6">
            Questions, answered.
          </h2>
          <p className="text-base sm:text-lg text-[var(--landing-text-muted)] leading-relaxed font-medium">
            Can’t find yours? Write to{" "}
            <Link href="mailto:hello@mylonex.com?subject=Question%20about%20Mylonex" className="faq-contact">hello@mylonex.com</Link>
          </p>
        </FadeIn>
        <FadeIn delay="100" className="lg:col-span-8">
          {questions.map(({ question, answer }, index) => (
            <details key={question} className="faq-item" name="landing-faq" open={index === 0}>
              <summary>
                <h3>{question}</h3>
                <span className="faq-sign" aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </FadeIn>
      </div>
    </section>
  );
}
