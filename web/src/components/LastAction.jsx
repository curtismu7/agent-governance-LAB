import { visible } from "../safeText";
import { Hops } from "./Bits";

// The raw hops of the last write, with the traceparent of every hop and the platform calls the engine simulated. Refusals show their code.
export default function LastAction({ last }) {
  if (!last) return null;
  return (
    <section className="panel last" data-testid="last-action" aria-label="Last action">
      <h2 className="panel__sub">Last action: <code>{last.route}</code> {last.ok ? "done" : `refused (${last.error})`}</h2>
      {!last.ok && last.detail && <div className="notice" data-tone="error" role="alert"><span className="notice__icon" aria-hidden="true">!</span><span className="notice__title">The action was refused</span><p className="notice__body">{visible(last.detail)}</p></div>}
      <Hops hops={last.hops} traceId={last.traceId} truncated={last.truncated} />
    </section>
  );
}
