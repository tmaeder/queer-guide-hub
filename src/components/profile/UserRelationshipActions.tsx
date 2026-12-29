import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { UserPlus, UserMinus, Shield, ShieldCheck, Check, X } from '@/components/icons';
import { useUserRelationships } from '@/hooks/useUserRelationships';
import { useSosAsk } from '@/components/safety/useSosAsk';
import { SosContactToggle } from '@/components/safety/SosContactToggle';
import { useAuth } from '@/hooks/useAuth';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface UserRelationshipActionsProps {
  targetUserId: string;
  compact?: boolean;
  targetName?: string | null;
}

export function UserRelationshipActions({
  targetUserId,
  compact = false,
  targetName,
}: UserRelationshipActionsProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const {
    addFriend,
    blockUser,
    removeRelationship,
    acceptFriendRequest,
    rejectFriendRequest,
    getRelationshipStatus,
    loading,
  } = useUserRelationships();
  const { askSos, sosDialog } = useSosAsk();

  // Don't show actions for the current user
  if (!user || user.id === targetUserId) {
    return null;
  }

  const relationshipStatus = getRelationshipStatus(targetUserId);

  const handleAddFriend = () =>
    askSos({
      userId: targetUserId,
      name: targetName,
      // Someone who already asked is accepted instead of asked back.
      when: relationshipStatus?.direction === 'received' ? 'accept' : 'request',
      run: () => addFriend(targetUserId),
    });
  const handleBlock = () => blockUser(targetUserId);
  const handleRemove = () => removeRelationship(targetUserId);
  const handleAccept = () => {
    const request = relationshipStatus?.relationship;
    if (!request) return;
    askSos({
      userId: targetUserId,
      name: targetName,
      when: 'accept',
      run: () => acceptFriendRequest(request.id),
    });
  };
  const handleReject = () =>
    relationshipStatus?.relationship && rejectFriendRequest(relationshipStatus.relationship.id);

  // If user is blocked, show unblock option
  if (relationshipStatus?.type === 'block' && relationshipStatus.direction === 'sent') {
    return (
      <Button
        variant="destructive"
        size={compact ? 'sm' : 'default'}
        onClick={handleRemove}
        disabled={loading}
      >
        <ShieldCheck size={16} />
        {t('profile.relationship.unblock', { defaultValue: 'Unblock' })}
      </Button>
    );
  }

  // If there's a pending friend request sent by current user
  if (
    relationshipStatus?.type === 'friend' &&
    relationshipStatus.direction === 'sent' &&
    relationshipStatus.status === 'pending'
  ) {
    return (
      <Button
        variant="outline"
        size={compact ? 'sm' : 'default'}
        onClick={handleRemove}
        disabled={loading}
      >
        <UserMinus size={16} />
        {t('profile.relationship.cancelRequest', { defaultValue: 'Cancel request' })}
      </Button>
    );
  }

  // If there's a pending friend request received by current user
  if (
    relationshipStatus?.type === 'friend' &&
    relationshipStatus.direction === 'received' &&
    relationshipStatus.status === 'pending'
  ) {
    if (compact) {
      return (
        <div className="flex gap-1">
          {sosDialog}
          <Button
            variant="default"
            size="sm"
            onClick={handleAccept}
            disabled={loading}
            aria-label={t('profile.relationship.accept', { defaultValue: 'Accept' })}
          >
            <Check size={16} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleReject}
            disabled={loading}
            aria-label={t('profile.relationship.reject', { defaultValue: 'Reject' })}
          >
            <X size={16} />
          </Button>
        </div>
      );
    }

    return (
      <div className="flex gap-2">
        {sosDialog}
        <Button variant="default" onClick={handleAccept} disabled={loading}>
          <Check size={16} />
          {t('profile.relationship.accept', { defaultValue: 'Accept' })}
        </Button>
        <Button variant="outline" onClick={handleReject} disabled={loading}>
          <X size={16} />
          {t('profile.relationship.reject', { defaultValue: 'Reject' })}
        </Button>
      </div>
    );
  }

  // If users are friends
  if (relationshipStatus?.type === 'friend' && relationshipStatus.status === 'accepted') {
    return (
      <div className="flex flex-wrap gap-2">
        {!compact && <SosContactToggle userId={targetUserId} name={targetName} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size={compact ? 'sm' : 'default'} disabled={loading}>
              <UserMinus size={16} />
              {t('profile.relationship.friends', { defaultValue: 'Friends' })}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={handleRemove}>
              <UserMinus size={16} className="mr-2" />
              {t('profile.relationship.unfriend', { defaultValue: 'Unfriend' })}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleBlock}>
              <Shield size={16} className="mr-2" />
              {t('profile.relationship.block', { defaultValue: 'Block' })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  // Default state - no relationship exists
  return (
    <>
      {sosDialog}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="default" size={compact ? 'sm' : 'default'} disabled={loading}>
            <UserPlus size={16} />
            {t('profile.relationship.addFriend', { defaultValue: 'Add friend' })}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={handleAddFriend}>
            <UserPlus size={16} className="mr-2" />
            {t('profile.relationship.sendRequest', { defaultValue: 'Send friend request' })}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleBlock}>
            <Shield size={16} className="mr-2" />
            {t('profile.relationship.blockUser', { defaultValue: 'Block user' })}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
