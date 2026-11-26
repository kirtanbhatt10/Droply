import { categoryFor } from '@droply/shared';
import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileText,
  FileVideo,
} from 'lucide-react';
import { cn } from '../utils/cn';

const ICONS = {
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  document: FileText,
  archive: FileArchive,
  code: FileCode,
  other: File,
} as const;

export function FileGlyph({
  name,
  mime,
  className,
}: {
  name: string;
  mime?: string;
  className?: string;
}) {
  const Icon = ICONS[categoryFor(name, mime)];
  return <Icon aria-hidden="true" className={cn('size-5 text-muted', className)} />;
}
