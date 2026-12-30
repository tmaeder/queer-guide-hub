import React, { useState, useRef } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Upload, X, Image as ImageIcon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { uploadImageToR2, deletePublicImage } from '@/lib/uploadImageToR2';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { useSecurityValidation } from '@/hooks/useSecurityValidation';

interface ImageUploadProps {
  value?: string;
  onValueChange: (url: string) => void;
  label?: string;
  required?: boolean;
  id?: string;
  accept?: string;
  maxSize?: number; // in MB
}

export function ImageUpload({
  value,
  onValueChange,
  label = 'Upload Image',
  required,
  id,
  accept = 'image/*',
  maxSize = 5, // 5MB default
}: ImageUploadProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { validateFileUpload } = useSecurityValidation();
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(value || null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file size
    if (file.size > maxSize * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: `Please select an image smaller than ${maxSize}MB`,
        variant: 'destructive',
      });
      return;
    }

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Invalid file type',
        description: 'Please select an image file',
        variant: 'destructive',
      });
      return;
    }

    if (!user) {
      toast({
        title: 'Authentication required',
        description: 'You must be logged in to upload files',
        variant: 'destructive',
      });
      return;
    }

    setUploading(true);

    try {
      // Validate file security first
      const validation = await validateFileUpload(file.name, file.size, file.type);
      if (!validation.is_valid) {
        throw new Error(validation.errors.join(', '));
      }

      const publicUrl = await uploadImageToR2(file, 'cms-media');

      setPreview(publicUrl);
      onValueChange(publicUrl);

      toast({
        title: 'Upload successful',
        description: 'Your image has been uploaded successfully',
      });
    } catch (error) {
      console.error('Unexpected error:', error);
      toast({
        title: 'Upload failed',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
      // Clear the input value to allow uploading the same file again
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemove = async () => {
    if (!value) return;

    try {
      await deletePublicImage(value);
    } catch (error) {
      toast({
        title: 'Remove failed',
        description: error instanceof Error ? error.message : 'Could not remove image',
        variant: 'destructive',
      });
      return;
    }

    setPreview(null);
    onValueChange('');
  };

  const handleClick = () => {
    fileInputRef.current?.click();
  };

  return (
    <div style={{ flexDirection: 'column' }} className="flex gap-2">
      {label && (
        <Label htmlFor={id} style={{ alignItems: 'center' }} className="flex gap-2">
          <ImageIcon size={16} />
          {label}
          {required && <span className="text-destructive">*</span>}
        </Label>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={handleFileSelect}
        className="hidden"
        id={id}
      />

      {preview ? (
        <Card className="relative">
          <CardContent className="p-4">
            <div
              role="presentation"
              className="relative"
              onMouseEnter={(e) => {
                const overlay = e.currentTarget.querySelector('[data-overlay]') as HTMLElement;
                if (overlay) overlay.style.opacity = '1';
              }}
              onMouseLeave={(e) => {
                const overlay = e.currentTarget.querySelector('[data-overlay]') as HTMLElement;
                if (overlay) overlay.style.opacity = '0';
              }}
            >
              <img
                src={preview}
                alt="Preview"
                style={{
                  width: '100%',
                  height: 192,
                  objectFit: 'contain',
                  borderRadius: 'var(--radius-element)',
                }}
              />
              <div
                data-overlay=""
                className="absolute flex transition-opacity duration-fast"
                style={{
                  inset: 0,
                  backgroundColor: 'hsl(var(--foreground) / 0.5)',
                  opacity: 0,
                  borderRadius: 'var(--radius-element)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={handleClick} disabled={uploading}>
                    <Upload size={16} className="mr-2" />
                    Replace
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleRemove}>
                    <X size={16} className="mr-2" />
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card
          style={{ borderStyle: 'dashed' }}
          className="cursor-pointer transition-colors duration-fast"
          onClick={handleClick}
        >
          <CardContent className="p-8 text-center">
            {uploading ? (
              <div style={{ flexDirection: 'column', alignItems: 'center' }} className="flex gap-2">
                <TrackLoader size={32} />
                <p className="text-sm text-muted-foreground m-0">Uploading...</p>
              </div>
            ) : (
              <div style={{ flexDirection: 'column', alignItems: 'center' }} className="flex gap-2">
                <Upload size={32} className="text-muted-foreground" />
                <p className="text-sm text-muted-foreground m-0">Click to upload an image</p>
                <p className="text-xs text-muted-foreground m-0">Max size: {maxSize}MB</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
