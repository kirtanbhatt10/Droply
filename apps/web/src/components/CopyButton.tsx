import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from '../stores/toasts';
import { copyText } from '../utils/clipboard';
import { Button } from './ui/Button';

interface CopyButtonProps {
  text: string;
  label: string;
  copiedLabel?: string;
}

export function CopyButton({ text, label, copiedLabel = 'Copied' }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } else {
          toast.error('Copy failed', 'Select the text and copy it manually.');
        }
      }}
    >
      {copied ? copiedLabel : label}
    </Button>
  );
}
