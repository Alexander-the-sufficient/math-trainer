import { chainParts, type Method } from '../../core/method.ts';

/** A verified method chain, e.g. 9 × 78 = 780 − 78 = 702. Wraps only at the = signs. */
export function MethodChain({ method, className = '' }: { method: Method; className?: string }) {
  const parts = chainParts(method);
  return (
    <span className={`chain ${className}`}>
      {parts.map((p, i) => (
        <span key={i} className={i === parts.length - 1 ? 'chain-part chain-answer' : 'chain-part'}>
          {i > 0 && <span className="chain-eq"> = </span>}
          {p}
        </span>
      ))}
    </span>
  );
}
