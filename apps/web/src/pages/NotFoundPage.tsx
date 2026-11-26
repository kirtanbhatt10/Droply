import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md pt-16">
      <h1 className="display text-[clamp(2.8rem,10vw,4rem)]">Nothing here</h1>
      <p className="mt-4 text-muted">
        This address isn’t part of Droply. If someone sent you a room link, scan their QR code again
        or type the code.
      </p>
      <div className="mt-6 flex gap-3">
        <Link
          to="/"
          className="inline-flex h-10 items-center rounded-full bg-accent px-4 font-medium text-accent-ink"
        >
          Send files
        </Link>
        <Link
          to="/join"
          className="inline-flex h-10 items-center rounded-full border border-line bg-surface px-4 font-medium"
        >
          Receive files
        </Link>
      </div>
    </div>
  );
}
