import type { Repositories } from "@/data/repositories";
import { LocalConnection } from "./connection";
import { LocalActivityRepository } from "./repositories/activity-repository";
import { LocalAdminRepository } from "./repositories/admin-repository";
import { LocalAutomationRepository } from "./repositories/automation-repository";
import { LocalBoardRepository } from "./repositories/board-repository";
import { LocalBoardShareRepository } from "./repositories/board-share-repository";
import { LocalBookingSavedBlockRepository } from "./repositories/booking-saved-block-repository";
import { LocalBookingSavedServiceRepository } from "./repositories/booking-saved-service-repository";
import { LocalSubscriptionRepository } from "./repositories/subscription-repository";
import { LocalItemFavouriteRepository } from "./repositories/item-favourite-repository";
import { LocalBookingTemplateRepository } from "./repositories/booking-template-repository";
import { LocalBookingPublicationRepository } from "./repositories/booking-publication-repository";
import { LocalBookingScheduleRepository } from "./repositories/booking-schedule-repository";
import { LocalCalendarRepository } from "./repositories/calendar-repository";
import { LocalBoardTemplateRepository } from "./repositories/board-template-repository";
import { LocalSavedViewRepository } from "./repositories/saved-view-repository";
import { LocalDocRepository } from "./repositories/doc-repository";
import { LocalBaselineRepository } from "./repositories/baseline-repository";
import { LocalCommentRepository } from "./repositories/comment-repository";
import { LocalDashboardShareRepository } from "./repositories/dashboard-share-repository";
import { LocalItemAssetRepository } from "./repositories/item-asset-repository";
import { LocalItemShareRepository } from "./repositories/item-share-repository";
import { LocalBookingRequestRepository, LocalBookingSendBackRepository } from "./repositories/booking-send-back-repository";
import { LocalStakeholderPortalRepository } from "./repositories/stakeholder-portal-repository";
import { LocalWorkspaceListRepository } from "./repositories/workspace-list-repository";
import { LocalItemLinkRepository } from "./repositories/item-link-repository";
import { LocalItemReadRepository } from "./repositories/item-read-repository";
import { LocalItemVisitRepository } from "./repositories/item-visit-repository";
import { LocalItemRepository } from "./repositories/item-repository";
import { LocalMessageRepository } from "./repositories/message-repository";
import { LocalNotificationPreferencesRepository, LocalNotificationRepository } from "./repositories/notification-repository";
import { LocalOnboardingRepository } from "./repositories/onboarding-repository";
import { LocalTeamRepository } from "./repositories/team-repository";
import { LocalTagRepository } from "./repositories/tag-repository";
import { LocalTrackerRepository } from "./repositories/tracker-repository";
import { LocalUserRepository } from "./repositories/user-repository";
import { LocalWorkspaceRepository } from "./repositories/workspace-repository";

export interface LocalRepositoriesOptions {
  /** Database name override (used by tests to isolate state). */
  databaseName?: string;
  /** Whether to apply seed data on first open. Defaults to true. */
  seed?: boolean;
}

/** The local set carries two extras: its connection, and the password stand-in the auth provider checks. */
export type LocalRepositories = Repositories & {
  connection: LocalConnection;
  automations: LocalAutomationRepository;
  onboarding: LocalOnboardingRepository;
};

export function isLocalRepositories(repos: Repositories): repos is LocalRepositories {
  return repos.onboarding instanceof LocalOnboardingRepository;
}

export function createLocalRepositories(options: LocalRepositoriesOptions = {}): LocalRepositories {
  const connection = new LocalConnection({ name: options.databaseName, seed: options.seed });
  // Supabase has database triggers to fill the automation queue; IndexedDB has
  // none, so the item repository is handed the queue and fills it as it writes.
  const automations = new LocalAutomationRepository(connection);
  return {
    connection,
    automations,
    users: new LocalUserRepository(connection),
    workspaces: new LocalWorkspaceRepository(connection),
    onboarding: new LocalOnboardingRepository(connection),
    teams: new LocalTeamRepository(connection),
    boards: new LocalBoardRepository(connection),
    items: new LocalItemRepository(connection, automations),
    links: new LocalItemLinkRepository(connection),
    trackers: new LocalTrackerRepository(connection),
    tags: new LocalTagRepository(connection),
    docs: new LocalDocRepository(connection),
    comments: new LocalCommentRepository(connection, automations),
    itemAssets: new LocalItemAssetRepository(connection),
    workspaceLists: new LocalWorkspaceListRepository(connection),
    stakeholderPortals: new LocalStakeholderPortalRepository(connection),
    bookingTemplates: new LocalBookingTemplateRepository(connection),
    bookingPublications: new LocalBookingPublicationRepository(),
    bookingSchedules: new LocalBookingScheduleRepository(),
    calendar: new LocalCalendarRepository(),
    boardTemplates: new LocalBoardTemplateRepository(connection),
    savedViews: new LocalSavedViewRepository(connection),
    baselines: new LocalBaselineRepository(connection),
    bookingSavedBlocks: new LocalBookingSavedBlockRepository(connection),
    bookingSavedServices: new LocalBookingSavedServiceRepository(connection),
    subscriptions: new LocalSubscriptionRepository(connection),
    itemFavourites: new LocalItemFavouriteRepository(connection),
    boardShares: new LocalBoardShareRepository(connection),
    itemShares: new LocalItemShareRepository(connection),
    bookingRequests: new LocalBookingRequestRepository(connection),
    bookingSendBacks: new LocalBookingSendBackRepository(connection),
    dashboardShares: new LocalDashboardShareRepository(connection),
    itemReads: new LocalItemReadRepository(connection),
    itemVisits: new LocalItemVisitRepository(),
    messages: new LocalMessageRepository(connection),
    activities: new LocalActivityRepository(connection),
    notifications: new LocalNotificationRepository(connection),
    notificationPreferences: new LocalNotificationPreferencesRepository(connection),
    admin: new LocalAdminRepository(connection),
  };
}
