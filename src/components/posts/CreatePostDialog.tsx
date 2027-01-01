import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  buildPostValidationPayload,
  extractMentionsAndTags,
  preSubmitCheck,
} from './postValidation';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFormValidation } from '@/components/security/EnhancedFormValidator';
import { useToast } from '@/hooks/use-toast';
import {
  PenSquare,
  Image as ImageIcon,
  Link as LinkIcon,
  BarChart3,
  Globe,
  Users,
  Lock,
  X,
  Plus,
  AtSign,
  Hash,
} from '@/components/icons';
import { useCommunityPosts, CreatePostData } from '@/hooks/useCommunityPosts';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { SELF_LABELS, SELF_LABEL_TEXT, type SelfLabel } from '@/lib/atprotoModeration';
import { useBlueskyIdentity } from '@/hooks/useBlueskyIdentity';
import { Checkbox } from '@/components/ui/checkbox';

/** Messages from preSubmitCheck → locale keys. */
const PRE_SUBMIT_KEYS: Record<string, string> = {
  'Post content cannot be empty': 'posts.error.empty',
  'Poll needs at least 2 options': 'posts.error.pollOptions',
  'Only HTTP and HTTPS URLs are allowed': 'posts.error.protocol',
  'Please enter a valid URL': 'posts.error.url',
};

interface CreatePostDialogProps {
  children?: React.ReactNode;
}

export const CreatePostDialog = ({ children }: CreatePostDialogProps) => {
  const { user } = useAuth();
  const { profile } = useProfile();
  const { createPost, isCreatingPost } = useCommunityPosts();
  const { validateFormData } = useFormValidation();
  const { toast } = useToast();
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');
  const [postType, setPostType] = useState<'text' | 'image' | 'link' | 'poll'>('text');
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [labels, setLabels] = useState<SelfLabel[]>([]);
  const [crossPost, setCrossPost] = useState(false);
  const { identity: bluesky } = useBlueskyIdentity();
  const canCrossPost = !!bluesky && visibility === 'public';
  const [images, setImages] = useState<string[]>([]);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkDescription, setLinkDescription] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [_mentions, setMentions] = useState<Array<{ user_id: string; username: string }>>([]);
  const [_tags, setTags] = useState<string[]>([]);

  const handleSubmit = async () => {
    const preErr = preSubmitCheck(postType, {
      content,
      linkUrl,
      linkTitle,
      linkDescription,
      pollOptions,
    });
    if (preErr) {
      toast({
        title:
          preErr.field === 'content'
            ? t('common.error', 'Error')
            : t('posts.error.invalidInput', 'Invalid input'),
        description: t(PRE_SUBMIT_KEYS[preErr.message] ?? '', { defaultValue: preErr.message }),
        variant: 'destructive',
      });
      return;
    }

    // Type-scoped security validation — avoid false positives like empty
    // pollOptions on a text post.
    const { data: validationData, fields: validationFields } = buildPostValidationPayload(
      postType,
      { content, linkUrl, linkTitle, linkDescription, pollOptions },
    );
    const validation = await validateFormData(validationData, validationFields);
    if (!validation.isValid) {
      toast({
        title: t('posts.error.validation', 'This post cannot be published'),
        description: validation.errors.join(', '),
        variant: 'destructive',
      });
      return;
    }

    const postData: CreatePostData = {
      content: content.trim(),
      post_type: postType,
      visibility,
      ...extractMentionsAndTags(content),
      labels,
      crossPostDid: canCrossPost && crossPost ? bluesky?.did : undefined,
    };

    if (postType === 'image' && images.length > 0) {
      postData.images = images;
    }

    if (postType === 'link' && linkUrl) {
      // Additional URL validation
      try {
        const url = new URL(linkUrl);
        if (!['http:', 'https:'].includes(url.protocol)) {
          toast({
            title: t('posts.error.urlTitle', 'Invalid URL'),
            description: t('posts.error.protocol', 'Only HTTP and HTTPS URLs are allowed'),
            variant: 'destructive',
          });
          return;
        }
      } catch {
        toast({
          title: t('posts.error.urlTitle', 'Invalid URL'),
          description: t('posts.error.url', 'Please enter a valid URL'),
          variant: 'destructive',
        });
        return;
      }

      postData.link_url = linkUrl;
      postData.link_title = linkTitle;
      postData.link_description = linkDescription;
    }

    if (postType === 'poll' && pollOptions.filter((opt) => opt.trim()).length >= 2) {
      postData.poll_options = {
        options: pollOptions.filter((opt) => opt.trim()),
        multiple_choice: false,
        expires_at: null,
      };
    }

    try {
      await createPost(postData);
      toast({
        title: t('groups.toast.success', 'Success'),
        description: t('posts.created', 'Post published.'),
      });
      handleClose();
    } catch (_error) {
      toast({
        title: t('common.error', 'Error'),
        description: t('posts.createFailedText', 'Failed to create post. Please try again.'),
        variant: 'destructive',
      });
    }
  };

  const handleClose = () => {
    setOpen(false);
    setContent('');
    setPostType('text');
    setVisibility('public');
    setLabels([]);
    setCrossPost(false);
    setImages([]);
    setLinkUrl('');
    setLinkTitle('');
    setLinkDescription('');
    setPollOptions(['', '']);
    setMentions([]);
    setTags([]);
  };

  const addPollOption = () => {
    if (pollOptions.length < 6) {
      setPollOptions([...pollOptions, '']);
    }
  };

  const removePollOption = (index: number) => {
    if (pollOptions.length > 2) {
      setPollOptions(pollOptions.filter((_, i) => i !== index));
    }
  };

  const updatePollOption = (index: number, value: string) => {
    const newOptions = [...pollOptions];
    newOptions[index] = value;
    setPollOptions(newOptions);
  };

  const getPostTypeIcon = () => {
    switch (postType) {
      case 'image':
        return <ImageIcon size={16} />;
      case 'link':
        return <LinkIcon size={16} />;
      case 'poll':
        return <BarChart3 size={16} />;
      default:
        return <PenSquare size={16} />;
    }
  };

  const getVisibilityIcon = () => {
    switch (visibility) {
      case 'followers':
        return <Users size={16} />;
      case 'private':
        return <Lock size={16} />;
      default:
        return <Globe size={16} />;
    }
  };

  if (!user) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children || (
          <Button>
            <PenSquare size={16} className="mr-2" />
            {t('groups.post.create', 'Create post')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent style={{ maxWidth: 672, maxHeight: '80vh', overflowY: 'auto' }}>
        <DialogHeader>
          <DialogTitle>{t('groups.post.create', 'Create post')}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* User Info */}
          <div className="flex items-center gap-4">
            <Avatar style={{ height: 40, width: 40 }}>
              <AvatarImage src={profile?.avatar_url || undefined} />
              <AvatarFallback>
                {profile?.display_name?.charAt(0)?.toUpperCase() || 'U'}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <p>{profile?.display_name || t('map.entityType.user', 'User')}</p>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  {getVisibilityIcon()}
                  <span className="ml-1 capitalize">{visibility}</span>
                </Badge>
                <Badge variant="outline" className="text-xs">
                  {getPostTypeIcon()}
                  <span className="ml-1 capitalize">
                    {t(`posts.type.${postType}`, { defaultValue: postType })}
                  </span>
                </Badge>
              </div>
            </div>
          </div>

          {/* Post Type Selection */}
          <div className="grid grid-cols-4 gap-2">
            <Button
              variant={postType === 'text' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPostType('text')}
            >
              <PenSquare size={16} className="mr-1" />
              {t('posts.type.text', 'Text')}
            </Button>
            <Button
              variant={postType === 'image' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPostType('image')}
            >
              <ImageIcon size={16} className="mr-1" />
              {t('posts.type.image', 'Image')}
            </Button>
            <Button
              variant={postType === 'link' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPostType('link')}
            >
              <LinkIcon size={16} className="mr-1" />
              {t('posts.type.link', 'Link')}
            </Button>
            <Button
              variant={postType === 'poll' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPostType('poll')}
            >
              <BarChart3 size={16} className="mr-1" />
              {t('posts.type.poll', 'Poll')}
            </Button>
          </div>

          {/* Main Content */}
          <div className="flex flex-col gap-2">
            <Textarea
              placeholder={t(
                'posts.placeholder',
                "What's on your mind? Use @ to mention users and # for tags...",
              )}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              style={{ minHeight: 120, resize: 'none' }}
              maxLength={5000}
            />

            {/* Mention and Tag Hints */}
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-1">
                <AtSign size={12} />
                <span>{t('posts.mentionHint', 'Type @ to mention users')}</span>
              </div>
              <div className="flex items-center gap-1">
                <Hash size={12} />
                <span>{t('posts.tagHint', 'Type # to add tags')}</span>
              </div>
            </div>
          </div>

          {/* Post Type Specific Content */}
          {postType === 'image' && (
            <Card>
              <CardContent className="p-4">
                <Label>{t('posts.imageUrls', 'Image URLs (one per line)')}</Label>
                <Textarea
                  placeholder="https://example.com/image1.jpg&#10;https://example.com/image2.jpg"
                  value={images.join('\n')}
                  onChange={(e) =>
                    setImages(e.target.value.split('\n').filter((url) => url.trim()))
                  }
                  rows={3}
                />
              </CardContent>
            </Card>
          )}

          {postType === 'link' && (
            <Card>
              <CardContent style={{ flexDirection: 'column' }} className="p-4 flex gap-4">
                <div>
                  <Label htmlFor="link-url">{t('posts.linkUrl', 'Link URL')}</Label>
                  <Input
                    id="link-url"
                    placeholder="https://example.com"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="link-title">{t('posts.linkTitle', 'Title (optional)')}</Label>
                  <Input
                    id="link-title"
                    placeholder={t('posts.linkTitlePlaceholder', 'Link title')}
                    value={linkTitle}
                    onChange={(e) => setLinkTitle(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="link-desc">
                    {t('groups.collections.descriptionLabel', 'Description (optional)')}
                  </Label>
                  <Textarea
                    id="link-desc"
                    placeholder={t(
                      'posts.linkDescriptionPlaceholder',
                      'Brief description of the link',
                    )}
                    value={linkDescription}
                    onChange={(e) => setLinkDescription(e.target.value)}
                    rows={2}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {postType === 'poll' && (
            <Card>
              <CardContent style={{ flexDirection: 'column' }} className="p-4 flex gap-4">
                <Label>{t('groups.post.pollOptions', 'Poll options')}</Label>
                {pollOptions.map((option, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <Input
                      placeholder={t('groups.post.option', 'Option {{n}}', { n: index + 1 })}
                      value={option}
                      onChange={(e) => updatePollOption(index, e.target.value)}
                    />
                    {pollOptions.length > 2 && (
                      <Button variant="outline" size="icon" onClick={() => removePollOption(index)}>
                        <X size={16} />
                      </Button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 6 && (
                  <Button variant="outline" size="sm" onClick={addPollOption}>
                    <Plus size={16} className="mr-1" />
                    {t('groups.post.addOption', 'Add option')}
                  </Button>
                )}
              </CardContent>
            </Card>
          )}

          {/* Visibility Selection */}
          <div className="flex flex-col gap-2">
            <Label>Post Visibility</Label>
            <Select
              value={visibility}
              onValueChange={(value: string) => setVisibility(value as typeof visibility)}
            >
              <SelectTrigger aria-label="Post visibility">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="public">
                  <div className="flex items-center gap-2">
                    <Globe size={16} />
                    <span>Public - Anyone can see this post</span>
                  </div>
                </SelectItem>
                <SelectItem value="followers">
                  <div className="flex items-center gap-2">
                    <Users size={16} />
                    <span>Followers - Only people who follow you</span>
                  </div>
                </SelectItem>
                <SelectItem value="private">
                  <div className="flex items-center gap-2">
                    <Lock size={16} />
                    <span>Private - Only you can see this</span>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Content warnings (Bluesky self-labels) */}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Content warning</legend>
            <p className="text-xs text-muted-foreground">
              Add a label if your images contain adult or graphic content. Viewers choose how
              labelled media is shown.
            </p>
            <div className="flex flex-wrap gap-2">
              {SELF_LABELS.map((l) => {
                const on = labels.includes(l);
                return (
                  <Button
                    key={l}
                    type="button"
                    size="sm"
                    variant={on ? 'default' : 'outline'}
                    aria-pressed={on}
                    onClick={() =>
                      setLabels((cur) => (on ? cur.filter((x) => x !== l) : [...cur, l]))
                    }
                  >
                    {SELF_LABEL_TEXT[l]}
                  </Button>
                );
              })}
            </div>
          </fieldset>

          {canCrossPost && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="cross-post-bluesky"
                checked={crossPost}
                onCheckedChange={(v) => setCrossPost(v === true)}
              />
              <Label htmlFor="cross-post-bluesky" className="text-sm">
                {t('posts.crossPost', 'Also post to Bluesky as @{{handle}}', {
                  handle: bluesky?.handle,
                })}
              </Label>
            </div>
          )}

          {/* Character count */}
          <div className="text-right text-xs text-muted-foreground">
            {t('posts.characters', '{{n}}/{{max}} characters', { n: content.length, max: 5000 })}
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={handleClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button onClick={handleSubmit} disabled={!content.trim() || isCreatingPost}>
              {isCreatingPost && <TrackLoader size={16} />}
              {isCreatingPost ? t('posts.posting', 'Posting...') : t('posts.submit', 'Post')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
