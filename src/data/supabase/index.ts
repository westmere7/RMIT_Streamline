import type { Repositories } from "@/data/repositories";
import { SupabaseAutomationRepository } from "./repositories/automation-repository";
import { SupabaseBoardRepository } from "./repositories/board-repository";
import { SupabaseBoardShareRepository } from "./repositories/board-share-repository";
import { SupabaseBookingSavedBlockRepository } from "./repositories/booking-saved-block-repository";
import { SupabaseBookingSavedServiceRepository } from "./repositories/booking-saved-service-repository";
import { SupabaseSubscriptionRepository } from "./repositories/subscription-repository";
import { SupabaseItemFavouriteRepository } from "./repositories/item-favourite-repository";
import { SupabaseBookingTemplateRepository } from "./repositories/booking-template-repository";
import { SupabaseBookingPublicationRepository } from "./repositories/booking-publication-repository";
import { SupabaseBookingScheduleRepository } from "./repositories/booking-schedule-repository";
import { SupabaseCalendarRepository } from "./repositories/calendar-repository";
import { SupabaseBoardTemplateRepository } from "./repositories/board-template-repository";
import { SupabaseSavedViewRepository } from "./repositories/saved-view-repository";
import { SupabaseDocRepository } from "./repositories/doc-repository";
import { SupabaseBaselineRepository } from "./repositories/baseline-repository";
import { SupabaseDashboardShareRepository } from "./repositories/dashboard-share-repository";
import { SupabaseItemLinkRepository } from "./repositories/item-link-repository";
import { SupabaseItemRepository } from "./repositories/item-repository";
import { SupabaseItemAssetRepository } from "./repositories/item-asset-repository";
import { SupabaseItemShareRepository } from "./repositories/item-share-repository";
import { SupabaseBookingRequestRepository, SupabaseBookingSendBackRepository } from "./repositories/booking-send-back-repository";
import { SupabaseStakeholderPortalRepository } from "./repositories/stakeholder-portal-repository";
import { SupabaseWorkspaceListRepository } from "./repositories/workspace-list-repository";
import {
  SupabaseActivityRepository,
  SupabaseAdminRepository,
  SupabaseCommentRepository,
  SupabaseItemReadRepository,
  SupabaseItemVisitRepository,
  SupabaseNotificationPreferencesRepository,
  SupabaseNotificationRepository,
} from "./repositories/misc-repositories";
import { SupabaseMessageRepository } from "./repositories/message-repository";
import { SupabaseOnboardingRepository } from "./repositories/onboarding-repository";
import { SupabaseTagRepository } from "./repositories/tag-repository";
import { SupabaseTeamRepository } from "./repositories/team-repository";
import { SupabaseTrackerRepository } from "./repositories/tracker-repository";
import { SupabaseUserRepository } from "./repositories/user-repository";
import { SupabaseWorkspaceRepository } from "./repositories/workspace-repository";

/**
 * Supabase repositories. Each maps 1:1 to a table in `supabase/migrations/`.
 *
 * Notes that apply across the set:
 *  - Table and column names are snake_case; `rows.ts` holds the mappers.
 *  - `board_columns.settings`, `item_column_values.value_json`,
 *    `activities.metadata` and the tracker sheet `columns`/`rows` are JSONB and
 *    store the TypeScript unions verbatim.
 *  - Deletes lean on `on delete cascade`, so removing a parent row is enough.
 *  - Ids come from `gen_random_uuid()`; every write returns the stored row.
 *  - RLS filters reads, so a query returning no rows can mean "not permitted".
 */
export function createSupabaseRepositories(): Repositories {
  return {
    users: new SupabaseUserRepository(),
    workspaces: new SupabaseWorkspaceRepository(),
    onboarding: new SupabaseOnboardingRepository(),
    teams: new SupabaseTeamRepository(),
    boards: new SupabaseBoardRepository(),
    items: new SupabaseItemRepository(),
    links: new SupabaseItemLinkRepository(),
    trackers: new SupabaseTrackerRepository(),
    tags: new SupabaseTagRepository(),
    docs: new SupabaseDocRepository(),
    comments: new SupabaseCommentRepository(),
    itemAssets: new SupabaseItemAssetRepository(),
    workspaceLists: new SupabaseWorkspaceListRepository(),
    stakeholderPortals: new SupabaseStakeholderPortalRepository(),
    itemShares: new SupabaseItemShareRepository(),
    bookingRequests: new SupabaseBookingRequestRepository(),
    bookingSendBacks: new SupabaseBookingSendBackRepository(),
    bookingTemplates: new SupabaseBookingTemplateRepository(),
    bookingPublications: new SupabaseBookingPublicationRepository(),
    bookingSchedules: new SupabaseBookingScheduleRepository(),
    calendar: new SupabaseCalendarRepository(),
    boardTemplates: new SupabaseBoardTemplateRepository(),
    savedViews: new SupabaseSavedViewRepository(),
    baselines: new SupabaseBaselineRepository(),
    bookingSavedBlocks: new SupabaseBookingSavedBlockRepository(),
    bookingSavedServices: new SupabaseBookingSavedServiceRepository(),
    subscriptions: new SupabaseSubscriptionRepository(),
    itemFavourites: new SupabaseItemFavouriteRepository(),
    boardShares: new SupabaseBoardShareRepository(),
    dashboardShares: new SupabaseDashboardShareRepository(),
    itemReads: new SupabaseItemReadRepository(),
    itemVisits: new SupabaseItemVisitRepository(),
    messages: new SupabaseMessageRepository(),
    activities: new SupabaseActivityRepository(),
    automations: new SupabaseAutomationRepository(),
    notifications: new SupabaseNotificationRepository(),
    notificationPreferences: new SupabaseNotificationPreferencesRepository(),
    admin: new SupabaseAdminRepository(),
  };
}
