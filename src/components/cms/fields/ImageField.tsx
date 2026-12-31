import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import { ImageIcon, X, ExternalLink, FolderOpen } from '@/components/icons';
import MediaPickerDialog from '@/components/cms/media/MediaPickerDialog';

/**
 * Single image field for the 'image' type.
 * Shows an image preview if a URL value exists.
 * Provides a URL text input to set/change the image.
 * Shows a placeholder when empty.
 */
export function ImageField({ field, value, onChange, error, disabled }: FieldProps) {
  const imageUrl = (value as string) ?? '';
  const [inputValue, setInputValue] = useState(imageUrl);
  const [imgError, setImgError] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Sync input when value changes externally
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setInputValue((value as string) ?? '');
    setImgError(false);
  }, [value]);

  const handleApply = () => {
    onChange(inputValue.trim() || null);
    setImgError(false);
  };

  const handleClear = () => {
    if (disabled) return;
    setInputValue('');
    onChange(null);
    setImgError(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleApply();
    }
  };

  const hasPreview = Boolean(imageUrl) && !imgError;

  return (
    <FieldWrapper field={field} error={error}>
      {/* Image preview */}
      <div
        className={
          hasPreview
            ? 'flex items-center gap-2'
            : 'rounded-element border border-input overflow-hidden'
        }
      >
        {hasPreview ? (
          <div className="relative group max-w-[40%] min-w-0">
            <img
              src={imageUrl}
              alt={field.label}
              role="presentation"
              className="block h-auto max-h-32 max-w-full rounded-element"
              onError={() => setImgError(true)}
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex flex-wrap items-center justify-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
              <a
                href={imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-full bg-background/90 hover:bg-background text-foreground mr-2"
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="p-2 rounded-full bg-white/90 hover:bg-white text-destructive"
                  title="Remove image"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="h-32 flex flex-col items-center justify-center text-muted-foreground">
            <ImageIcon className="w-8 h-8 mb-2 opacity-40" />
            <span className="text-xs mb-2">
              {imgError ? 'Failed to load image' : 'No image set'}
            </span>
            {!disabled && (
              <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                <FolderOpen className="w-4 h-4 mr-1" />
                Browse Media
              </Button>
            )}
          </div>
        )}

        {/* URL input + Browse */}
        <div
          className={
            hasPreview ? 'flex min-w-0 flex-1 gap-2' : 'p-2 border-t border-input flex gap-2'
          }
        >
          <Input
            id={field.name}
            type="url"
            value={inputValue}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInputValue(e.target.value)}
            onBlur={handleApply}
            onKeyDown={handleKeyDown}
            placeholder={field.placeholder || 'Enter image URL...'}
            disabled={disabled}
            className="min-w-0 flex-1"
          />
          {!disabled && (
            <Button
              aria-label="Choose image"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPickerOpen(true)}
              className="shrink-0"
            >
              <FolderOpen className="w-4 h-4" />
            </Button>
          )}
          {!disabled && imageUrl && (
            <Button
              aria-label="Clear image"
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClear}
              className="shrink-0"
            >
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Media Picker Dialog */}
      <MediaPickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={() => {}}
        onSelectUrl={(url) => {
          setInputValue(url);
          onChange(url);
          setImgError(false);
          setPickerOpen(false);
        }}
        mimeFilter="image/"
      />
    </FieldWrapper>
  );
}
