import { useTranslation } from 'react-i18next';
import { useState, useRef, useCallback } from 'react';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import {
  Heart,
  MessageCircle,
  Reply,
  MoreHorizontal,
  Send,
  Trash2,
  Edit,
  AtSign,
  Hash,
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
import { useComments, PostComment, CreateCommentData } from '@/hooks/useComments';
import { useAuth } from '@/hooks/useAuth';
import { formatDistanceToNow } from 'date-fns';
import { dateFnsLocaleFor } from '@/i18n/dateFnsLocale';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ContentSanitizer } from '@/components/security/ContentSanitizer';
import { AvatarDecor } from '@/components/profile/AvatarDecor';

interface CommentsSectionProps {
  postId: string;
}

interface CommentItemProps {
  comment: PostComment;
  onLike: (commentId: string) => void;
  onUnlike: (commentId: string) => void;
  onDelete: (commentId: string) => void;
  onReply: (commentId: string, username: string) => void;
}

const CommentItem = ({ comment, onLike, onUnlike, onDelete, onReply }: CommentItemProps) => {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const isOwnComment = user?.id === comment.user_id;

  const handleLikeToggle = () => {
    if (comment.user_liked) {
      onUnlike(comment.id);
    } else {
      onLike(comment.id);
    }
  };

  const renderCommentContent = () => {
    let content = comment.content;

    // Handle mentions
    if (comment.mentions && Array.isArray(comment.mentions)) {
      (comment.mentions as Array<{ username: string }>).forEach((mention) => {
        const mentionRegex = new RegExp(`@${mention.username}`, 'g');
        content = content.replace(
          mentionRegex,
          `<span class="text-primary font-medium">@${mention.username}</span>`,
        );
      });
    }

    // Handle hashtags (simple implementation)
    content = content.replace(/#(\w+)/g, '<span class="text-primary font-medium">#$1</span>');

    return (
      <ContentSanitizer content={content} allowedTags={['span', 'br', 'strong', 'em', 'u', 'a']} />
    );
  };

  return (
    <>
      <div className="flex gap-4 py-4">
        <AvatarDecor userId={comment.user_id} size={40}>
          <Avatar>
            <AvatarImage src={comment.profiles?.avatar_url || undefined} />
            <AvatarFallback>
              {comment.profiles?.display_name?.charAt(0)?.toUpperCase() || 'U'}
            </AvatarFallback>
          </Avatar>
        </AvatarDecor>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <LocalizedLink to={`/user/${comment.user_id}`} className="font-medium text-sm">
              {comment.profiles?.display_name || t('common.unknownUser', 'Someone')}
            </LocalizedLink>
            <span className="text-xs text-muted-foreground">
              {formatDistanceToNow(new Date(comment.created_at), {
                addSuffix: true,
                locale: dateFnsLocaleFor(i18n?.language),
              })}
            </span>
          </div>

          <div className="text-sm mb-2">{renderCommentContent()}</div>

          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={handleLikeToggle} disabled={!user}>
              <Heart
                className="transition-transform group-active:scale-90"
                style={{
                  width: 12,
                  height: 12,
                  marginRight: 4,
                  ...(comment.user_liked && { fill: 'currentColor' }),
                }}
              />
              {comment.likes_count || 0}
            </Button>

            {user && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onReply(comment.id, comment.profiles?.display_name || 'User')}
              >
                <Reply size={12} className="mr-1" />
                {t('chat.reply.action', 'Reply')}
              </Button>
            )}
          </div>
        </div>

        {(isOwnComment || user) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('posts.comment.actions', 'Comment actions')}
              >
                <MoreHorizontal size={12} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isOwnComment && (
                <>
                  <DropdownMenuItem>
                    <Edit size={12} className="mr-2" />
                    {t('common.edit', 'Edit')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowDeleteDialog(true)}>
                    <Trash2 size={12} className="mr-2" />
                    {t('common.delete', 'Delete')}
                  </DropdownMenuItem>
                </>
              )}
              {!isOwnComment && <DropdownMenuItem>Report Comment</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('posts.comment.delete', 'Delete comment')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'posts.comment.deleteText',
                'Are you sure you want to delete this comment? This action cannot be undone.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onDelete(comment.id);
                setShowDeleteDialog(false);
              }}
            >
              {t('common.delete', 'Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export const CommentsSection = ({ postId }: CommentsSectionProps) => {
  const { user } = useAuth();
  const {
    comments,
    isLoading,
    createComment,
    isCreatingComment,
    likeComment,
    unlikeComment,
    deleteComment,
  } = useComments(postId);

  const { t } = useTranslation();
  const [newComment, setNewComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; username: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleReply = useCallback(
    (commentId: string, username: string) => {
      setReplyingTo({ id: commentId, username });
      setNewComment(`@${username} `);
      setTimeout(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(
          newComment.length + username.length + 2,
          newComment.length + username.length + 2,
        );
      }, 100);
    },
    [newComment],
  );

  const handleSubmitComment = () => {
    if (!newComment.trim() || !user) return;

    // Parse mentions from the comment
    const mentionRegex = /@(\w+)/g;
    const mentions: Array<{ user_id: string; username: string }> = [];
    let match;

    while ((match = mentionRegex.exec(newComment)) !== null) {
      const username = match[1];
      // In a real implementation, you'd look up the user_id by username
      // For now, we'll just store the username
      mentions.push({ user_id: '', username });
    }

    const commentData: CreateCommentData = {
      content: newComment.trim(),
      parent_comment_id: replyingTo?.id,
      mentions: mentions.length > 0 ? mentions : undefined,
    };

    createComment(commentData);
    setNewComment('');
    setReplyingTo(null);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmitComment();
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent>
          <div className="flex flex-col gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex gap-4 animate-pulse">
                <div className="h-8 w-8 bg-accent rounded-full" />
                <div className="flex-1 flex flex-col gap-2">
                  <div className="h-3 bg-accent rounded-badge w-1/4" />
                  <div className="h-4 bg-accent rounded-badge w-3/4" />
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent>
        {/* Comments Header */}
        <div className="p-4">
          <p className="font-medium flex items-center gap-2">
            <MessageCircle size={16} />
            {t('posts.comment.title', 'Comments ({{n}})', { n: comments.length })}
          </p>
        </div>

        {/* Add Comment */}
        {user && (
          <div className="p-4">
            {replyingTo && (
              <div className="mb-2 p-2 bg-accent rounded-badge text-xs text-muted-foreground">
                {t('posts.comment.replyingTo', 'Replying to {{name}}', {
                  name: replyingTo.username,
                })}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReplyingTo(null);
                    setNewComment('');
                  }}
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
              </div>
            )}

            <div className="flex gap-4">
              <Avatar>
                <AvatarImage src={user.user_metadata?.avatar_url} />
                <AvatarFallback>{user.email?.charAt(0)?.toUpperCase() || 'U'}</AvatarFallback>
              </Avatar>

              <div className="flex-1">
                <Textarea
                  ref={textareaRef}
                  placeholder={t(
                    'posts.comment.placeholder',
                    'Add a comment... Use @ to mention users and # for tags',
                  )}
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  onKeyDown={handleKeyPress}
                  maxLength={500}
                />

                <div className="flex items-center justify-between mt-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <AtSign size={12} />
                      <span>{t('posts.comment.mention', 'mention')}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Hash size={12} />
                      <span>{t('posts.comment.tag', 'tag')}</span>
                    </div>
                    <span>• {t('posts.comment.shortcut', 'Ctrl+Enter to post')}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{newComment.length}/500</span>
                    <Button
                      size="sm"
                      onClick={handleSubmitComment}
                      disabled={!newComment.trim() || isCreatingComment}
                    >
                      <Send size={12} className="mr-1" />
                      {isCreatingComment
                        ? t('posts.posting', 'Posting...')
                        : t('posts.submit', 'Post')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Comments List */}
        <div className="[&>*]:border-b [&>*]:border-border">
          {comments.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <MessageCircle size={32} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
              <p className="text-sm">
                {t('posts.comment.none', 'No comments yet. Be the first to comment!')}
              </p>
            </div>
          ) : (
            <div className="px-4">
              {comments.map((comment) => (
                <CommentItem
                  key={comment.id}
                  comment={comment}
                  onLike={likeComment}
                  onUnlike={unlikeComment}
                  onDelete={deleteComment}
                  onReply={handleReply}
                />
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
