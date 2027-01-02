import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Crown,
  Shield,
  User,
  MessageSquare,
  MoreVertical,
  UserMinus,
  ArrowUpDown,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { SocialLinksDisplay } from '@/components/profile/SocialLinksDisplay';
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
import { useGroupMemberManagement } from '@/hooks/useGroupMemberManagement';
import { AvatarDecor } from '@/components/profile/AvatarDecor';

interface GroupMember {
  user_id: string;
  role: string;
  joined_at: string;
  profiles: { display_name: string; avatar_url: string; social_links?: Record<string, unknown> };
}
interface GroupMembersListProps {
  members: GroupMember[];
  canManage: boolean;
  groupId?: string;
  onStartConversation?: (userId: string) => void;
  onMembersChanged?: () => void;
}

export function GroupMembersList({
  members,
  canManage,
  groupId,
  onStartConversation,
  onMembersChanged,
}: GroupMembersListProps) {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const { changeRole, removeMember } = useGroupMemberManagement(groupId);
  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'admin':
        return <Crown size={12} />;
      case 'moderator':
        return <Shield size={12} />;
      default:
        return <User size={12} />;
    }
  };
  const getRoleColor = (role: string) => {
    switch (role) {
      case 'admin':
        return 'destructive';
      case 'moderator':
        return 'secondary';
      default:
        return 'outline';
    }
  };
  const handleRoleChange = async (member: GroupMember) => {
    const newRole = member.role === 'moderator' ? 'member' : 'moderator';
    await changeRole.mutateAsync({ userId: member.user_id, newRole });
    onMembersChanged?.();
  };
  const handleRemove = async (member: GroupMember) => {
    await removeMember.mutateAsync({ userId: member.user_id });
    onMembersChanged?.();
    setRemovingId(null);
  };
  return (
    <div className="flex flex-col gap-4">
      {members.map((member) => (
        <Card key={member.user_id}>
          <CardContent>
            <div className="flex items-center justify-between p-4">
              <div className="flex items-center gap-4">
                <AvatarDecor userId={member.user_id} size={40}>
                  <Avatar>
                    <AvatarImage src={member.profiles.avatar_url || undefined} />
                    <AvatarFallback>
                      {member.profiles.display_name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </AvatarDecor>
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium">{member.profiles.display_name}</p>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        getRoleColor(member.role) as
                          'default' | 'secondary' | 'destructive' | 'outline'
                      }
                      className="border-0"
                    >
                      <span className="flex items-center gap-1">
                        {getRoleIcon(member.role)}
                        {t(`groups.role.${member.role}`, { defaultValue: member.role })}
                      </span>
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {t('groups.manage.joined', 'Joined {{date}}', {
                        date: new Date(member.joined_at).toLocaleDateString(i18n?.language),
                      })}
                    </span>
                  </div>
                  {member.profiles.social_links &&
                    Object.keys(member.profiles.social_links).length > 0 && (
                      <div className="mt-2">
                        <SocialLinksDisplay socialLinks={member.profiles.social_links} size="sm" />
                      </div>
                    )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {member.user_id !== user?.id && onStartConversation && (
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => onStartConversation(member.user_id)}
                  >
                    <MessageSquare size={16} className="mr-2" />
                    {t('groups.manage.message', 'Message')}
                  </Button>
                )}
                {canManage && groupId && member.role !== 'admin' && member.user_id !== user?.id && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="soft" size="sm">
                        <MoreVertical size={16} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => handleRoleChange(member)}>
                        <ArrowUpDown size={16} className="mr-2" />
                        {member.role === 'moderator'
                          ? t('groups.manage.demote', 'Demote to member')
                          : t('groups.manage.promote', 'Promote to moderator')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setRemovingId(member.user_id)}
                        className="text-destructive"
                      >
                        <UserMinus size={16} className="mr-2" />
                        {t('groups.manage.removeFromGroup', 'Remove from group')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
      <AlertDialog open={!!removingId} onOpenChange={(open) => !open && setRemovingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('groups.manage.removeTitle', 'Remove member')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'groups.manage.removeText',
                'Remove this member from the group? They can rejoin later.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const m = members.find((x) => x.user_id === removingId);
                if (m) handleRemove(m);
              }}
            >
              {t('common.remove', 'Remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
