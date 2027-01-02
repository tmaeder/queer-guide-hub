import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { easing } from '@/lib/motion';
import { duration } from '@/lib/animation';
import { MotionCard as Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Heart,
  MessageCircle,
  Share2,
  MoreHorizontal,
  Globe,
  Users,
  Lock,
  ExternalLink,
  Trash2,
  Edit,
  Flag,
  ChevronDown,
  ChevronUp,
  VolumeX,
  Volume2,
  UserPlus,
  UserMinus,
} from '@/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { formatDistanceToNow } from 'date-fns';
import { dateFnsLocaleFor } from '@/i18n/dateFnsLocale';
import { CommunityPost } from '@/hooks/useCommunityPosts';
import { CommentsSection } from './CommentsSection';
import { ReportContentDialog } from '@/components/moderation/ReportContentDialog';
import { useAuth } from '@/hooks/useAuth';
import { ContentSanitizer } from '@/components/security/ContentSanitizer';
import { ContentWarningGate } from '@/components/moderation/ContentWarningGate';
import { useSocialModeration } from '@/hooks/useSocialModeration';
import { useFollows } from '@/hooks/useFollows';
import type { PostModeration } from '@/lib/atprotoModeration';
import { AvatarDecor } from '@/components/profile/AvatarDecor';

interface PostCardProps {
  post: CommunityPost;
  onLike?: (postId: string) => void;
  onUnlike?: (postId: string) => void;
  onDelete?: (postId: string) => void;
  isLiking?: boolean;
  /** Bluesky moderation decision for this post (from usePostModeration). */
  moderation?: PostModeration;
}

export const PostCard = ({ post, onLike, onUnlike, onDelete, moderation }: PostCardProps) => {
  const { user } = useAuth();
  const reduced = useReducedMotion() ?? false;
  const { t, i18n } = useTranslation();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);

  const isOwnPost = user?.id === post.user_id;
  const { mutedUserIds, mute, unmute } = useSocialModeration();
  const { isFollowing, follow, unfollow } = useFollows();
  const authorMuted = mutedUserIds.includes(post.user_id);
  const following = isFollowing(post.user_id);

  const handleLikeToggle = () => {
    if (post.user_liked) {
      onUnlike?.(post.id);
    } else {
      onLike?.(post.id);
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/posts/${post.id}`;
    const title = t('posts.shareTitle', 'Post by {{name}}', {
      name: post.profiles?.display_name || t('common.unknownUser', 'Someone'),
    });
    const text = post.content.slice(0, 100) + (post.content.length > 100 ? '...' : '');

    if (navigator.share && navigator.canShare && navigator.canShare({ title, text, url })) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        // share dismissed
      }
    }

    // Fallback: copy to clipboard
    try {
      await navigator.clipboard.writeText(url);
    } catch (error) {
      console.error('Failed to copy to clipboard:', error);
    }
  };

  const getVisibilityIcon = () => {
    switch (post.visibility) {
      case 'followers':
        return <Users size={12} />;
      case 'private':
        return <Lock size={12} />;
      default:
        return <Globe size={12} />;
    }
  };

  const getVisibilityLabel = () => {
    switch (post.visibility) {
      case 'followers':
        return 'Followers';
      case 'private':
        return 'Private';
      default:
        return 'Public';
    }
  };

  const renderPostContent = () => {
    let content = post.content;

    // Handle mentions
    if (post.mentions && Array.isArray(post.mentions)) {
      (post.mentions as Array<{ username: string }>).forEach((mention) => {
        const mentionRegex = new RegExp(`@${mention.username}`, 'g');
        content = content.replace(
          mentionRegex,
          `<span class="text-primary font-medium cursor-pointer hover:underline">@${mention.username}</span>`,
        );
      });
    }

    // Handle hashtags
    if (post.tags && Array.isArray(post.tags)) {
      post.tags.forEach((tag: string) => {
        const tagRegex = new RegExp(`#${tag}`, 'g');
        content = content.replace(
          tagRegex,
          `<span class="text-primary font-medium cursor-pointer hover:underline">#${tag}</span>`,
        );
      });
    }

    // Generic hashtag handling for tags not in the tags array
    content = content.replace(
      /#(\w+)/g,
      '<span class="text-primary font-medium cursor-pointer hover:underline">#$1</span>',
    );

    const contentElement = (
      <div className="flex flex-col gap-4">
        <ContentSanitizer
          content={content}
          style={{ whiteSpace: 'pre-wrap' }}
          allowedTags={['span', 'br', 'strong', 'em', 'u', 'a', 'p']}
        />

        {/* Display tags as badges */}
        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {post.tags.map((tag, index) => (
              <Badge key={index} variant="secondary" className="text-xs cursor-pointer">
                #{tag}
              </Badge>
            ))}
          </div>
        )}

        {/* Images */}
        {post.images && post.images.length > 0 && (
          <ContentWarningGate moderation={moderation}>
            <div className="grid gap-2 grid-cols-1 sm:grid-cols-2">
              {post.images.slice(0, 4).map((image, index) => (
                <div
                  key={index}
                  className="relative bg-muted rounded-element overflow-hidden"
                  style={{ aspectRatio: '16/9' }}
                >
                  <img
                    src={image}
                    alt=""
                    role="presentation"
                    className="w-full h-full object-cover"
                    onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                      const target = e.target as HTMLImageElement;
                      target.style.display = 'none';
                    }}
                  />
                </div>
              ))}
              {post.images.length > 4 && (
                <div
                  className="bg-muted rounded-element flex items-center justify-center text-muted-foreground"
                  style={{ aspectRatio: '16/9' }}
                >
                  {t('posts.more', '+{{n}} more', { n: post.images.length - 4 })}
                </div>
              )}
            </div>
          </ContentWarningGate>
        )}

        {/* Link Preview */}
        {post.post_type === 'link' && post.link_url && (
          <Card>
            <CardContent className="p-4">
              <a
                href={post.link_url}
                target="_blank"
                rel="noopener noreferrer"
                className="block -m-2 p-4 rounded-element transition-colors hover:bg-muted no-underline text-foreground"
              >
                <div className="flex items-start gap-4">
                  <ExternalLink size={20} className="text-muted-foreground mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    {post.link_title && (
                      <p
                        className="font-medium text-foreground mb-1 overflow-hidden"
                        style={{
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                        }}
                      >
                        {post.link_title}
                      </p>
                    )}
                    {post.link_description && (
                      <p
                        className="text-sm text-muted-foreground mb-1 overflow-hidden"
                        style={{
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                        }}
                      >
                        {post.link_description}
                      </p>
                    )}
                    <span className="text-xs text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap block">
                      {new URL(post.link_url).hostname}
                    </span>
                  </div>
                </div>
              </a>
            </CardContent>
          </Card>
        )}

        {/* Poll */}
        {post.post_type === 'poll' && post.poll_options && (
          <Card>
            <CardContent style={{ flexDirection: 'column' }} className="p-4 flex gap-4">
              <p className="font-medium">{t('posts.type.poll', 'Poll')}</p>
              <div className="flex flex-col gap-2">
                {(post.poll_options as { options?: string[] })?.options?.map(
                  (option: string, index: number) => (
                    <Button
                      key={index}
                      variant="outline"
                      style={{ width: '100%', justifyContent: 'flex-start', height: 'auto' }}
                      className="text-left pt-4 pb-4"
                      disabled
                    >
                      <span
                        className="rounded-full mr-4 shrink-0 inline-block"
                        style={{
                          width: 24,
                          height: 24,
                          border: '2px solid hsl(var(--muted-foreground))',
                        }}
                      ></span>
                      {option}
                    </Button>
                  ),
                ) || []}
              </div>
              <span className="text-xs text-muted-foreground">
                {t('posts.noVoting', 'Voting is not available yet')}
              </span>
            </CardContent>
          </Card>
        )}
      </div>
    );

    return contentElement;
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-4">
            <AvatarDecor userId={post.user_id} size={40}>
              <Avatar style={{ height: 40, width: 40 }}>
                <AvatarImage src={post.profiles?.avatar_url || undefined} />
                <AvatarFallback>
                  {post.profiles?.display_name?.charAt(0)?.toUpperCase() || 'U'}
                </AvatarFallback>
              </Avatar>
            </AvatarDecor>
            <div>
              <LocalizedLink
                to={`/user/${post.user_id}`}
                style={{ color: 'inherit' }}
                className="font-medium no-underline"
              >
                {post.profiles?.display_name || t('common.unknownUser', 'Someone')}
              </LocalizedLink>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>
                  {(() => {
                    const d = post.created_at ? new Date(post.created_at) : null;
                    return d && !Number.isNaN(d.getTime())
                      ? formatDistanceToNow(d, {
                          addSuffix: true,
                          locale: dateFnsLocaleFor(i18n?.language),
                        })
                      : '';
                  })()}
                </span>
                <span>&bull;</span>
                <div className="flex items-center gap-1">
                  {getVisibilityIcon()}
                  <span>{getVisibilityLabel()}</span>
                </div>
                {post.post_type !== 'text' && (
                  <>
                    <span>&bull;</span>
                    <Badge variant="outline" className="text-xs capitalize">
                      {t(`posts.type.${post.post_type}`, { defaultValue: post.post_type })}
                    </Badge>
                  </>
                )}
              </div>
            </div>
          </div>

          {(isOwnPost || user) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  style={{ height: 32, width: 32 }}
                  aria-label={t('events.detail.moreOptions', 'More options')}
                >
                  <MoreHorizontal size={16} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isOwnPost && (
                  <>
                    <DropdownMenuItem>
                      <Edit size={16} className="mr-2" />
                      {t('posts.edit', 'Edit post')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => setShowDeleteDialog(true)}
                    >
                      <Trash2 size={16} className="mr-2" />
                      {t('posts.delete', 'Delete post')}
                    </DropdownMenuItem>
                  </>
                )}
                {!isOwnPost && user && (
                  <DropdownMenuItem
                    onClick={() => (following ? unfollow : follow).mutate(post.user_id)}
                  >
                    {following ? (
                      <UserMinus size={16} className="mr-2" />
                    ) : (
                      <UserPlus size={16} className="mr-2" />
                    )}
                    {following
                      ? t('home.news.unfollow', 'Unfollow')
                      : t('profile.follow', 'Follow')}
                  </DropdownMenuItem>
                )}
                {!isOwnPost && user && (
                  <DropdownMenuItem
                    onClick={() => (authorMuted ? unmute : mute).mutate(post.user_id)}
                  >
                    {authorMuted ? (
                      <Volume2 size={16} className="mr-2" />
                    ) : (
                      <VolumeX size={16} className="mr-2" />
                    )}
                    {authorMuted ? 'Unmute account' : 'Mute account'}
                  </DropdownMenuItem>
                )}
                {!isOwnPost && user && (
                  <DropdownMenuItem onClick={() => setShowReportDialog(true)}>
                    <Flag size={16} className="mr-2" />
                    Report Post
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardHeader>

      <CardContent style={{ flexDirection: 'column' }} className="flex gap-4">
        {renderPostContent()}

        {/* Actions */}
        <div className="flex items-center justify-between pt-4">
          <div className="flex items-center gap-6">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLikeToggle}
              disabled={!user}
              style={post.user_liked ? { color: 'hsl(var(--foreground))' } : {}}
            >
              <Heart
                className="transition-transform group-active:scale-90"
                style={{
                  height: 16,
                  width: 16,
                  marginRight: 4,
                  ...(post.user_liked ? { fill: 'currentColor' } : {}),
                }}
              />
              <span>{post.likes_count || 0}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowComments(!showComments)}
              disabled={!user}
            >
              <MessageCircle size={16} className="mr-1" />
              <span>{post.comments_count || 0}</span>
              {showComments ? (
                <ChevronUp size={16} className="ml-1" />
              ) : (
                <ChevronDown size={16} className="ml-1" />
              )}
            </Button>
          </div>

          <Button variant="ghost" size="sm" onClick={handleShare}>
            <Share2 size={16} />
          </Button>
        </div>

        {/* Comments Section */}
        <AnimatePresence initial={false}>
          {showComments && user && (
            <motion.div
              key="comments"
              initial={reduced ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={
                reduced ? { duration: 0 } : { duration: duration.fast, ease: easing.smooth }
              }
              className="overflow-hidden"
            >
              <div className="pt-4">
                <CommentsSection postId={post.id} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </CardContent>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('posts.delete', 'Delete post')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'posts.deleteText',
                'Are you sure you want to delete this post? This action cannot be undone.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onDelete?.(post.id);
                setShowDeleteDialog(false);
              }}
              className="bg-destructive text-destructive-foreground"
            >
              {t('common.delete', 'Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showReportDialog && (
        <ReportContentDialog
          open={showReportDialog}
          onOpenChange={setShowReportDialog}
          contentType="community_post"
          contentId={post.id}
          targetUserId={post.user_id}
        />
      )}
    </Card>
  );
};
