import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Upload, X, Image as ImageIcon } from '@/components/icons';
import { uploadImageToR2 } from '@/lib/uploadImageToR2';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';

interface GroupImageUploadProps {
  currentImages?: string[];
  onImagesChange: (images: string[]) => void;
  maxImages?: number;
}

export const GroupImageUpload = ({
  currentImages = [],
  onImagesChange,
  maxImages = 5,
}: GroupImageUploadProps) => {
  const [isUploading, setIsUploading] = useState(false);
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0 || !user) return;

    const remainingSlots = maxImages - currentImages.length;
    if (remainingSlots <= 0) {
      toast({
        title: t('groups.images.limitTitle', 'Upload limit reached'),
        description: t('groups.images.limitText', 'Maximum number of images: {{n}}', {
          n: maxImages,
        }),
        variant: 'destructive',
      });
      return;
    }

    const filesToUpload = Array.from(files).slice(0, remainingSlots);
    setIsUploading(true);

    try {
      const uploadPromises = filesToUpload.map((file) => uploadImageToR2(file, 'group-images'));

      const uploadedUrls = await Promise.all(uploadPromises);
      const newImages = [...currentImages, ...uploadedUrls];
      onImagesChange(newImages);

      toast({
        title: t('groups.images.uploaded', 'Images uploaded'),
        description: t('groups.images.uploadedCount', 'Uploaded: {{n}}', {
          n: uploadedUrls.length,
        }),
      });
    } catch (error) {
      console.error('Error uploading images:', error);
      toast({
        title: t('groups.images.failedTitle', 'Upload failed'),
        description: t('groups.images.failedText', 'Failed to upload images. Please try again.'),
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const removeImage = (indexToRemove: number) => {
    const newImages = currentImages.filter((_, index) => index !== indexToRemove);
    onImagesChange(newImages);
  };

  const disabled = isUploading || currentImages.length >= maxImages;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label>
          {t('groups.images.title', 'Group images ({{n}}/{{max}})', {
            n: currentImages.length,
            max: maxImages,
          })}
        </Label>
        <div className="flex items-center gap-2">
          <Input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileUpload}
            disabled={disabled}
            id="group-image-upload"
          />
          <Label
            htmlFor="group-image-upload"
            className="flex items-center gap-2 px-4 py-2 transition-colors"
            style={{
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.5 : 1,
            }}
          >
            {isUploading ? (
              <>
                <TrackLoader size={16} />
                {t('groups.images.uploading', 'Uploading...')}
              </>
            ) : (
              <>
                <Upload size={16} />
                {t('groups.images.upload', 'Upload images')}
              </>
            )}
          </Label>
        </div>
        {currentImages.length >= maxImages && (
          <p className="text-sm text-muted-foreground">
            {t('groups.images.max', 'Maximum number of images reached.')}
          </p>
        )}
      </div>

      {currentImages.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {currentImages.map((imageUrl, index) => (
            <div key={index} className="relative group">
              <div className="overflow-hidden" style={{ aspectRatio: '1' }}>
                <img
                  src={imageUrl}
                  alt=""
                  role="presentation"
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                    const target = e.target as HTMLImageElement;
                    target.src = '/placeholder.svg';
                  }}
                />
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="opacity-0 group-hover:opacity-100"
                onClick={() => removeImage(index)}
              >
                <X size={12} />
              </Button>
            </div>
          ))}
        </div>
      )}

      {currentImages.length === 0 && (
        <div
          className=" border-dashed p-8 text-center"
          style={{ borderColor: 'hsl(var(--muted-foreground) / 0.3)' }}
        >
          <ImageIcon size={48} style={{ margin: '0 auto', opacity: 0.5 }} className="mb-4" />
          <p className="text-muted-foreground">
            {t('groups.images.none', 'No images uploaded yet')}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('groups.images.noneHint', 'Upload images to showcase your group')}
          </p>
        </div>
      )}
    </div>
  );
};
