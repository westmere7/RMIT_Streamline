"use client";

import { ImagePlus, KeyRound, Loader2, Trash2 } from "lucide-react";
import * as React from "react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { User } from "@/domain";
import { DEFAULT_WORK_HOURS, workHoursProblem } from "@/domain";
import { ChangePasswordDialog } from "@/features/auth/components/change-password-dialog";
import { AvatarCropDialog } from "@/features/profile/avatar-crop-dialog";
import { useProfileMutations } from "@/features/profile/hooks";
import { useWorkspaceList } from "@/features/workspace/list-hooks";
import { useWorkspace } from "@/features/workspace/workspace-context";

/** Timezones the team actually works in, plus whatever the profile already had. */
const TIMEZONES = ["Australia/Melbourne", "Australia/Sydney", "Asia/Ho_Chi_Minh", "Asia/Singapore", "Asia/Bangkok", "Europe/London", "UTC"];

export interface EditProfileDialogProps {
  user: User;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** An admin may change the email, which is the sign-in address too (canChangeEmail). */
  canChangeEmail?: boolean;
}

/** Edits one person's details. Who may open it is decided by the caller; the database enforces it too. */
export function EditProfileDialog({ user, open, onOpenChange, canChangeEmail = false }: EditProfileDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="edit-profile-dialog">
        {/* Mounted only while open, so the form re-initialises from the user each time. */}
        {open && <ProfileForm user={user} canChangeEmail={canChangeEmail} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ProfileForm({ user, canChangeEmail, onClose }: { user: User; canChangeEmail: boolean; onClose: () => void }) {
  const ws = useWorkspace();
  const groups = useWorkspaceList(ws.workspace.id, "STAKEHOLDER_GROUPS");
  const { save, changeEmail, changeAvatar, removeAvatar } = useProfileMutations(user.id);
  const isSelf = ws.currentUser.id === user.id;
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const [email, setEmail] = React.useState(user.email);
  const emailChanged = canChangeEmail && email.trim().toLowerCase() !== user.email.toLowerCase();
  const fileRef = React.useRef<HTMLInputElement>(null);
  // A chosen photo, being framed before it is uploaded.
  const [cropping, setCropping] = React.useState<File | null>(null);
  const [form, setForm] = React.useState({
    firstName: user.firstName,
    lastName: user.lastName,
    displayName: user.displayName,
    jobTitle: user.jobTitle ?? "",
    timezone: user.timezone,
    stakeholderGroup: user.stakeholderGroup ?? "",
    // Required: capacity is worked out from them. Nobody's set yet starts at 9 to 5.
    workHoursStart: user.workHoursStart || DEFAULT_WORK_HOURS.start,
    workHoursEnd: user.workHoursEnd || DEFAULT_WORK_HOURS.end,
  });
  const hoursProblem = workHoursProblem(form.workHoursStart, form.workHoursEnd);

  const zones = TIMEZONES.includes(user.timezone) ? TIMEZONES : [user.timezone, ...TIMEZONES];
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (hoursProblem) return;
    // The email first: it can be refused (the address is taken), and then nothing else changes either.
    if (emailChanged) {
      try {
        await changeEmail.mutateAsync(email);
      } catch {
        return;
      }
    }
    save.mutate(
      {
        firstName: form.firstName,
        lastName: form.lastName,
        displayName: form.displayName,
        jobTitle: form.jobTitle,
        timezone: form.timezone,
        stakeholderGroup: form.stakeholderGroup || null,
        workHoursStart: form.workHoursStart,
        workHoursEnd: form.workHoursEnd,
      },
      { onSuccess: onClose },
    );
  };

  return (
    <>
    <form onSubmit={(event) => void submit(event)} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{isSelf ? "Edit profile" : `Edit ${user.displayName}`}</DialogTitle>
        <DialogDescription>{isSelf ? "Name, contact details and photo." : "Name and contact details."}</DialogDescription>
      </DialogHeader>

      <div className="flex items-center gap-4">
        <UserAvatar user={user} size="xl" tooltip={false} className="size-16 text-base" />
        {/* A photo is the person's own to change: the avatars bucket takes writes
            only into the uploader's own folder, so an admin editing someone else
            sees the photo but no way to change it. */}
        {isSelf && (
          <div className="space-y-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              aria-label="Choose a profile photo"
              data-testid="avatar-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) setCropping(file);
              }}
            />
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={changeAvatar.isPending} onClick={() => fileRef.current?.click()} data-testid="avatar-upload">
                {changeAvatar.isPending ? <Loader2 className="animate-spin" /> : <ImagePlus />} {user.avatarUrl ? "Replace photo" : "Upload photo"}
              </Button>
              {user.avatarUrl && (
                <Button type="button" variant="ghost" size="sm" disabled={removeAvatar.isPending} onClick={() => removeAvatar.mutate()} aria-label="Remove photo">
                  <Trash2 />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="firstName" label="First name" value={form.firstName} onChange={(v) => set({ firstName: v })} />
        <Field id="lastName" label="Last name" value={form.lastName} onChange={(v) => set({ lastName: v })} />
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="displayName">Display name</Label>
          <Input id="displayName" value={form.displayName} onChange={(e) => set({ displayName: e.target.value })} required data-testid="profile-display-name" />
        </div>
        <Field id="jobTitle" label="Job title" value={form.jobTitle} onChange={(v) => set({ jobTitle: v })} />
        <div className="space-y-1.5">
          <Label htmlFor="stakeholderGroup">Department</Label>
          <select
            id="stakeholderGroup"
            value={form.stakeholderGroup}
            onChange={(e) => set({ stakeholderGroup: e.target.value })}
            className="h-9 w-full rounded-lg border border-border bg-transparent px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
            data-testid="profile-stakeholder"
          >
            <option value="">Not set</option>
            {groups.map((group) => (
              <option key={group.name} value={group.name}>
                {group.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="timezone">Timezone</Label>
          <select
            id="timezone"
            value={form.timezone}
            onChange={(e) => set({ timezone: e.target.value })}
            className="h-9 w-full rounded-lg border border-border bg-transparent px-2.5 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </div>

        {/* Read in their own timezone, so it says when to expect an answer. */}
        <div className="space-y-1.5">
          <Label htmlFor="workHoursStart">Work hours from</Label>
          <Input id="workHoursStart" type="time" required value={form.workHoursStart} onChange={(e) => set({ workHoursStart: e.target.value })} aria-invalid={!!hoursProblem} data-testid="profile-hours-start" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="workHoursEnd">to</Label>
          <Input id="workHoursEnd" type="time" required value={form.workHoursEnd} onChange={(e) => set({ workHoursEnd: e.target.value })} aria-invalid={!!hoursProblem} data-testid="profile-hours-end" />
        </div>
        {hoursProblem && (
          <p className="-mt-2 text-2xs text-destructive sm:col-span-2" role="alert" data-testid="profile-hours-problem">
            {hoursProblem}
          </p>
        )}

        {canChangeEmail ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="profile-email" />
            {emailChanged && <p className="text-2xs text-muted-foreground">{isSelf ? "You'll sign in with this address from now on." : `${user.firstName || user.displayName} will sign in with this address from now on.`}</p>}
          </div>
        ) : (
          <p className="text-2xs text-muted-foreground sm:col-span-2">
            Email is <span className="font-medium">{user.email}</span>. Ask an admin to change it.
          </p>
        )}

        {/* Your own only: an admin editing somebody never sees it. Its own dialog, because a
            password needs the current one and changes at once, apart from Save changes. */}
        {isSelf && (
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <Label>Password</Label>
            <Button type="button" variant="outline" size="sm" onClick={() => setPasswordOpen(true)} data-testid="profile-change-password">
              <KeyRound /> Change password
            </Button>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!form.displayName.trim() || !!hoursProblem || save.isPending || changeEmail.isPending} data-testid="profile-save">
          {save.isPending || changeEmail.isPending ? <Loader2 className="animate-spin" /> : null} Save changes
        </Button>
      </DialogFooter>
    </form>
    {/* Outside the form: React carries a submit up through portals, and the password form's must not save the profile. */}
    <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    <AvatarCropDialog
      file={cropping}
      onCancel={() => setCropping(null)}
      onConfirm={async (cropped) => {
        await changeAvatar.mutateAsync(cropped).catch(() => undefined);
        setCropping(null);
      }}
    />
    </>
  );
}

function Field({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
