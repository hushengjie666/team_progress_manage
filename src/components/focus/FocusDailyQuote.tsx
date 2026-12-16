import { Leaf } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useDailyQuote } from "../../dailyQuotes/DailyQuotesProvider";
import type { LibraryQuote } from "../../dailyQuotes/library";
import { QuoteDetails } from "../QuoteDetails";

export function FocusDailyQuote() {
  const { quote } = useDailyQuote();
  return <QuoteBar key={quote && `${quote.id}:${quote.text}`} quote={quote} />;
}

function QuoteBar({ quote }: { quote?: LibraryQuote | null }) {
  const body = useRef<HTMLParagraphElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => setTruncated(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, []);

  return (
    <section className="focus-quote" aria-label="每日一句">
      <div className="focus-quote-heading">
        <span className="focus-quote-label"><Leaf size={13} aria-hidden="true" />每日一句</span>
        {truncated && <button type="button" className="quote-link-button" aria-haspopup="dialog"
          onClick={() => setOpen(true)}>展开全文</button>}
      </div>
      {quote ? (
        <p ref={body} className="focus-quote-body" title={quote.text}>
          {/* Reflow pasted lines while keeping blank lines as paragraph boundaries. */}
          {quote.text.replace(/\r\n?/g, "\n").replace(/\n+/g, breaks => breaks.length === 1 ? " " : breaks)}
        </p>
      ) : <p className="muted">暂无启用名言</p>}
      {quote?.kind === "builtin" && quote.explanation && (
        <p className="focus-quote-explanation">{quote.explanation}</p>
      )}
      {open && quote && <QuoteDetails quote={quote} onClose={() => setOpen(false)} />}
    </section>
  );
}
