import { uploadImageToR2 } from '@/lib/uploadImageToR2';
import { useState, useCallback } from 'react';
import { useFileDrop } from '@/hooks/useFileDrop';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Upload, X, CheckCircle, AlertTriangle } from '@/components/icons';
import { bucketForTier, objectKeyForTier } from '@/lib/mediaAccess';
import { ACCESS_LEVELS, BRAND_CATEGORIES } from './types';
import type { AccessLevel, BrandCategory } from './types';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
];

interface UploadFile {
  file: File;
  id: string;
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  error?: string;
}

export function MediaUploadZone() {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [access, setAccess] = useState<AccessLevel>('public');
  const [brandCategory, setBrandCategory] = useState<BrandCategory | 'none'>('none');
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const uploadFile = useCallback(
    async (uf: UploadFile, tier: AccessLevel, category: BrandCategory | 'none') => {
      setFiles((prev) =>
        prev.map((f) =>
          f.id === uf.id ? { ...f, status: 'uploading' as const, progress: 10 } : f,
        ),
      );

      try {
        const ext = uf.file.name.split('.').pop() || 'bin';
        const bucket = bucketForTier(tier);
        // Public bytes go to cms-media (flat); private bytes to dam-private under a tier prefix.
        const path = objectKeyForTier(tier, `${crypto.randomUUID()}.${ext}`);

        setFiles((prev) => prev.map((f) => (f.id === uf.id ? { ...f, progress: 30 } : f)));

        let sourceUrl: string | null = null;
        if (tier === 'public' && uf.file.type.startsWith('image/')) {
          sourceUrl = await uploadImageToR2(uf.file, 'cms-media');
        } else {
          const { error: storageError } = await supabase.storage
            .from(bucket)
            .upload(path, uf.file, { contentType: uf.file.type });
          if (storageError) throw storageError;
        }

        setFiles((prev) => prev.map((f) => (f.id === uf.id ? { ...f, progress: 70 } : f)));

        const { error: dbError } = await untypedFrom('cms_media').insert({
          filename: path,
          original_filename: uf.file.name,
          mime_type: uf.file.type,
          file_size: uf.file.size,
          storage_path: sourceUrl ? null : path,
          source_url: sourceUrl,
          storage_bucket: sourceUrl ? 'r2' : bucket,
          access_level: tier,
          brand_category: category === 'none' ? null : category,
        });

        if (dbError) throw dbError;

        setFiles((prev) =>
          prev.map((f) => (f.id === uf.id ? { ...f, status: 'done' as const, progress: 100 } : f)),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed';
        setFiles((prev) =>
          prev.map((f) =>
            f.id === uf.id ? { ...f, status: 'error' as const, error: message } : f,
          ),
        );
      }
    },
    [],
  );

  const onDrop = useCallback(
    (accepted: File[]) => {
      if (!accepted.length) return;
      const newFiles: UploadFile[] = accepted.map((file) => ({
        file,
        id: crypto.randomUUID(),
        progress: 0,
        status: 'pending' as const,
      }));

      setFiles((prev) => [...prev, ...newFiles]);
      setExpanded(true);

      for (const uf of newFiles) {
        uploadFile(uf, access, brandCategory);
      }
    },
    [uploadFile, access, brandCategory],
  );

  const onDropEnd = useCallback(() => {
    const allDone = files.every((f) => f.status === 'done' || f.status === 'error');
    if (allDone && files.length > 0) {
      queryClient.invalidateQueries({ queryKey: ['unified-media'] });
    }
  }, [files, queryClient]);

  const { getRootProps, getInputProps, isDragActive } = useFileDrop({
    onDrop,
    accept: ALLOWED_TYPES,
    maxSize: MAX_FILE_SIZE,
    onDropRejected: (rejections) => {
      for (const r of rejections) {
        toast({ title: `Rejected: ${r.file.name}`, description: r.reason, variant: 'destructive' });
      }
    },
  });

  const clearCompleted = () => {
    setFiles((prev) => prev.filter((f) => f.status !== 'done'));
    queryClient.invalidateQueries({ queryKey: ['unified-media'] });
    if (files.every((f) => f.status === 'done')) {
      setExpanded(false);
    }
  };

  const activeCount = files.filter(
    (f) => f.status === 'uploading' || f.status === 'pending',
  ).length;
  const doneCount = files.filter((f) => f.status === 'done').length;

  return (
    <div className="flex flex-col gap-2">
      {/* New uploads inherit these DAM defaults; non-public tiers store bytes privately. */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">New uploads:</span>
        <Select value={access} onValueChange={(v) => setAccess(v as AccessLevel)}>
          <SelectTrigger style={{ width: 130 }} className="text-13">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ACCESS_LEVELS.map((a) => (
              <SelectItem key={a.value} value={a.value}>
                {a.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={brandCategory}
          onValueChange={(v) => setBrandCategory(v as BrandCategory | 'none')}
        >
          <SelectTrigger style={{ width: 150 }} className="text-13">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No category</SelectItem>
            {BRAND_CATEGORIES.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div
        {...getRootProps()}
        className={`border border-dashed p-4 text-center cursor-pointer transition-colors ${
          isDragActive ? 'bg-muted' : 'border border-border hover:border-foreground/50'
        }`}
      >
        <input {...getInputProps()} />
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Upload size={16} />
          {isDragActive ? 'Drop files to upload' : 'Drop files here or click to upload'}
        </div>
      </div>

      {expanded && files.length > 0 && (
        <div className="p-4 flex flex-col gap-2 bg-muted">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              {activeCount > 0 && `Uploading ${activeCount}...`}
              {activeCount === 0 && doneCount > 0 && `${doneCount} uploaded`}
            </p>
            <div className="flex gap-1">
              {doneCount > 0 && (
                <Button variant="ghost" size="sm" onClick={clearCompleted}>
                  Clear completed
                </Button>
              )}
              <Button
                aria-label="Collapse upload panel"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setExpanded(false);
                  onDropEnd();
                }}
              >
                <X size={14} />
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-2 text-xs">
                {f.status === 'done' && <CheckCircle size={12} />}
                {f.status === 'error' && <AlertTriangle size={12} />}
                <span className="truncate flex-1">{f.file.name}</span>
                {(f.status === 'uploading' || f.status === 'pending') && (
                  <Progress value={f.progress} className="w-20 h-1" />
                )}
                {f.status === 'error' && <span className="text-muted-foreground">{f.error}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
