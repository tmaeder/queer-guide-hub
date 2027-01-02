import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { PostCard } from './PostCard';
import { CreatePostDialog } from './CreatePostDialog';
import { useCommunityPosts } from '@/hooks/useCommunityPosts';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PenSquare, Users } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { usePostModeration } from '@/hooks/useSocialModeration';

interface UserPostsListProps {
  userId: string;
  isOwnProfile: boolean;
  /** Show only the newest N posts: no composer, nothing when empty or loading. */
  limit?: number;
  /** Rendered above a preview, only when there are posts to show. */
  heading?: ReactNode;
}

export const UserPostsList = ({ userId, isOwnProfile, limit, heading }: UserPostsListProps) => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { posts, isLoading, likePost, unlikePost, deletePost, isLikingPost, isDeletingPost } =
    useCommunityPosts(userId);
  // On a profile, labels still blur media; a muted author's own page stays readable (as on Bluesky).
  const moderation = usePostModeration(posts);
  const preview = limit !== undefined;

  if (preview && (isLoading || !posts.length)) return null;

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent>
              <div className="flex items-center gap-4 mb-4">
                <div className="h-10 w-10 bg-muted rounded-full"></div>
                <div className="flex flex-col gap-2">
                  <div className="h-4 bg-muted w-24"></div>
                  <div className="h-3 bg-muted w-32"></div>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <div className="h-4 bg-muted w-full"></div>
                <div className="h-4 bg-muted w-3/4"></div>
                <div className="h-4 bg-muted w-1/2"></div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (!posts.length) {
    return (
      <Card>
        <CardContent>
          <Users size={48} style={{ margin: '0 auto 16px' }} className="text-muted-foreground" />
          <h6 className="text-base font-medium mb-2">
            {isOwnProfile
              ? t('posts.list.emptyOwn', "You haven't posted anything yet")
              : t('groups.page.noPosts', 'No posts yet')}
          </h6>
          <p className="text-muted-foreground mb-4">
            {isOwnProfile
              ? t(
                  'posts.list.emptyOwnText',
                  'Share your thoughts, experiences, or ask questions with the community.',
                )
              : t('posts.list.emptyOther', 'No posts here yet.')}
          </p>
          {isOwnProfile && user && (
            <CreatePostDialog>
              <Button>
                <PenSquare size={16} className="mr-2" />
                {t('posts.list.first', 'Create your first post')}
              </Button>
            </CreatePostDialog>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {preview && heading}
      {/* Create Post Button for Own Profile */}
      {isOwnProfile && user && !preview && (
        <Card>
          <CardContent>
            <CreatePostDialog>
              <Button variant="outline">
                <PenSquare size={16} className="mr-2" />
                {t('groups.post.onYourMind', "What's on your mind?")}
              </Button>
            </CreatePostDialog>
          </CardContent>
        </Card>
      )}

      {/* Posts List */}
      <div className="flex flex-col gap-4">
        {(preview ? posts.slice(0, limit) : posts).map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onLike={likePost}
            onUnlike={unlikePost}
            onDelete={deletePost}
            isLiking={isLikingPost || isDeletingPost}
            moderation={moderation.get(post.id)}
          />
        ))}
      </div>
    </div>
  );
};
