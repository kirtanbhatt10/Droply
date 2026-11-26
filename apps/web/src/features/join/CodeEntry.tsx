import { pairingCodeSchema } from '@droply/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { normalizeCodeInput } from './codes';

interface CodeEntryProps {
  onSubmit: (code: string) => void;
  busy?: boolean;
  error?: string | null;
}

export function CodeEntry({ onSubmit, busy, error }: CodeEntryProps) {
  const [value, setValue] = useState('');
  const display = value.length > 4 ? `${value.slice(0, 4)}-${value.slice(4)}` : value;
  const complete = pairingCodeSchema.safeParse(value).success;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (complete) onSubmit(value);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <label htmlFor="pairing-code" className="font-medium">
        Pairing code
      </label>
      <input
        id="pairing-code"
        inputMode="text"
        autoComplete="one-time-code"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="K7PX-M2QD"
        value={display}
        onChange={(e) => setValue(normalizeCodeInput(e.target.value))}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'code-error' : 'code-help'}
        className="num h-16 w-full rounded-2xl border-2 border-line bg-surface px-5 text-center text-3xl font-bold tracking-[0.12em] uppercase placeholder:text-muted/40 focus:border-accent focus:outline-none"
        style={{ fontStretch: '80%' }}
      />
      {error ? (
        <p id="code-error" role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : (
        <p id="code-help" className="text-sm text-muted">
          Eight characters, shown under the sender’s QR code.
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" disabled={!complete || busy}>
        {busy ? 'Looking up the room…' : 'Find room'}
      </Button>
    </form>
  );
}
