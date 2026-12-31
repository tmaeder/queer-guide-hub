import { useQuery } from '@tanstack/react-query';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import { formatFileSize } from './utils';

interface BucketStats {
  source_type: string;
  bucket_name: string | null;
  count: number;
  total_bytes: number;
  optimized_count: number;
}

interface FormatStats {
  format: string;
  count: number;
}

export function StorageBreakdown() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['storage-breakdown'],
    queryFn: async () => {
      const { data, error } = await untypedRpc<{
        buckets: BucketStats[];
        formats: FormatStats[];
        totalFiles: number;
        totalBytes: number;
        totalOptimized: number;
      }>('admin_media_storage_summary');
      if (error || !data) throw new Error(error?.message ?? 'Missing storage summary');
      return data;
    },
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <TrackLoader size={24} />
      </div>
    );
  }

  if (isError || !data)
    return (
      <div role="alert">
        Could not load storage totals.{' '}
        <button type="button" className="underline" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    );

  const { buckets, formats, totalFiles, totalBytes, totalOptimized } = data;
  const optimPct = totalFiles > 0 ? Math.round((totalOptimized / totalFiles) * 100) : 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-headline font-bold">{totalFiles.toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">Total Files</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-headline font-bold">{formatFileSize(totalBytes)}</p>
            <p className="text-xs text-muted-foreground">Total Size</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-headline font-bold">{optimPct}%</p>
            <p className="text-xs text-muted-foreground">Optimized</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-headline font-bold">{formats.length}</p>
            <p className="text-xs text-muted-foreground">Formats</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* By source */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">By Source</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2">
              {buckets.map((b) => {
                const pct = totalFiles > 0 ? (b.count / totalFiles) * 100 : 0;
                return (
                  <div key={`${b.source_type}:${b.bucket_name}`} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span>
                        {b.source_type === 'image_asset'
                          ? 'Image Assets'
                          : b.bucket_name || 'CMS Media'}
                      </span>
                      <span className="text-muted-foreground">
                        {b.count.toLocaleString()} · {formatFileSize(b.total_bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-muted w-full">
                      <div className="h-full bg-foreground" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* By format */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">By Format</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2">
              {formats.slice(0, 10).map((f) => {
                const pct = totalFiles > 0 ? (f.count / totalFiles) * 100 : 0;
                return (
                  <div key={f.format} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="uppercase">{f.format}</span>
                      <span className="text-muted-foreground">{f.count.toLocaleString()}</span>
                    </div>
                    <div className="h-1.5 bg-muted w-full">
                      <div className="h-full bg-foreground" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
