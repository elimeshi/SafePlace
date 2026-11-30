import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import {
  BottomSheet,
  BottomTabs,
  CommentBubble,
  CommentMenuSheet,
  POST_SEPARATOR,
  PostMenuSheet,
  PostTopBar,
  ReportSheet,
  SheetRow,
  BlockSheetRow,
  Toast,
} from "@safeplace/ui";
import { theme } from "@/lib/theme";
import type { FeedPostActions } from "@/screens/feed/FeedPost";
import { entry, filteredMedia, media } from "@/screens/feed/fixtures";
import type { EntryLabel, FeedEntry } from "@/screens/feed/types";
import { AboutView } from "@/screens/profile/AboutScreen";
import { profileCopy } from "@/screens/profile/copy";
import { MeView } from "@/screens/profile/MeScreen";
import type { AvatarVM, PersonVM, ProfileVM, TileVM } from "@/screens/profile/model";
import { BlockConfirmSheet } from "@/screens/profile/parts";
import { PeopleView } from "@/screens/profile/PeopleScreen";
import { ProfileView, type ProfilePostsState } from "@/screens/profile/ProfileView";
import { SavedView } from "@/screens/profile/SavedScreen";
import { AppBar, LabCard, Phone, POSTS, ScrollArea, StatusBarMock } from "./fixtures";

/**
 * Phase 5a personal-area / profile / block screens of
 * docs/design/phase-5a-personal/personal-lab.html (`?bare=1&screen=<name>`),
 * rendered through the real screen views on the lab's own content, each tagged
 * `data-testid="lab-<name>"` for scripts/pixel-compare (cases-5a-profile.json).
 * Photos are the lab's abstract scenes (`fixture:<scene>` urls), never images.
 */

const noop = () => {};
const NOW = Date.now();
const SB = <StatusBarMock />;
const PHOTO = (scene: string): AvatarVM => ({ uri: `fixture:${scene}`, preset: null });
const INITIAL: AvatarVM = { uri: null, preset: null };

const actions: FeedPostActions = {
  resignMedia: () => Promise.resolve(null),
  open: noop,
  openAuthor: noop,
  openSource: noop,
  more: noop,
  like: noop,
  save: noop,
  share: noop,
  dismissNotice: noop,
  removeMedia: noop,
  appeal: noop,
};

const DAVID_ID = "u-דוד לוינסון";
const DAVID: ProfileVM = {
  id: DAVID_ID,
  name: "דוד לוינסון",
  bio: "אבא לשישה, מלמד גמרא בישיבה קטנה ברמות. אוהב ספרים ישנים, טיולים קצרים בשבת אחה״צ, וקפה שחור בלי סוכר. כאן בעיקר בשביל הקהילה.",
  memberSince: "2026-10-15T12:00:00Z",
  avatar: PHOTO("hills"),
  counts: { followers: 214, following: 96, groups: 5 },
  isSelf: false,
  following: false,
  canFollow: true,
};
const ME: ProfileVM = {
  id: "me",
  name: "אבי מזרחי",
  bio: "מתנדב בגמ״ח הספרים של השכונה. כותב פה על מה שקורה אצלנו ברמות.",
  memberSince: "2026-10-01T12:00:00Z",
  avatar: PHOTO("hills"),
  counts: { followers: 61, following: 48, groups: 3 },
  isSelf: true,
  following: false,
  canFollow: false,
};
const RACHEL: ProfileVM = {
  ...DAVID,
  id: "u-רחל מזרחי",
  name: "רחל מזרחי",
  bio: "מבשלת לשבתות של כל המשפחה, ומשתפת מתכונים פשוטים.",
  avatar: INITIAL,
  counts: { followers: 1240, following: 88, groups: 4 },
};
const NETANEL: ProfileVM = { ...DAVID, id: "u-נתנאל אדלר", name: "נתנאל אדלר", bio: "", avatar: INITIAL, counts: { followers: 3, following: 12, groups: 0 } };

const PUBLIC: EntryLabel = { kind: "public" };
const ready = (entries: FeedEntry[]): ProfilePostsState => ({ phase: "ready", entries, noticeDismissed: [] });

const davidPost = entry({
  id: "d0",
  author: DAVID.name,
  ageMin: 121,
  text: "סיימנו היום את מסכת ברכות עם התלמידים. רגע של שמחה אמיתית — תודה לכל ההורים שליוו.",
  label: PUBLIC,
  media: [media("d0-m", "books")],
  likes: 37,
  comments: 6,
});
const ownPost = entry({
  id: "own",
  author: ME.name,
  authorId: "me",
  ageMin: 0,
  text: "בוקר טוב מהטיול המשפחתי 🙏",
  label: PUBLIC,
  location: "נחל שורק",
  media: [media("own-m", "hills", "unclassified")],
});
const rachelPost = entry({
  id: "r0",
  author: RACHEL.name,
  ageMin: 61,
  text: "חלות לשבת — המתכון של סבתא, בפעם הראשונה בכתב.",
  label: PUBLIC,
  media: [filteredMedia("r0-m")],
  likes: 86,
  comments: 14,
});
const savedDavid = entry({
  id: "s0",
  author: DAVID.name,
  ageMin: 25 * 60 + 1,
  text: "הספרייה הביתית סוף סוף מסודרת. מי שצריך ספר — מוזמן לבקש.",
  label: { kind: "followers" },
  media: [media("s0-m", "books")],
  likes: 9,
  comments: 2,
  saved: true,
});
const savedYaakov = entry({
  id: "s1",
  author: "יעקב פרידמן",
  ageMin: 361,
  text: "נפתח מסלול הליכה חדש בפארק השכונתי — מומלץ לבוא בשעות הבוקר.",
  label: PUBLIC,
  media: [filteredMedia("s1-m")],
  likes: 15,
  comments: 3,
  saved: true,
});

const GRID_SCENES = ["street", "hills", "books", "table"];
const TILES: TileVM[] = Array.from({ length: 12 }, (_, i) => ({ postId: `t${i}`, uri: `fixture:${GRID_SCENES[(i * 3) % 4]}` }));

const PL: Array<[string, string, "p" | "r" | ""]> = [
  ["משה רוזנברג", "רכז מתנדבים, שכונת רמות", "p"],
  ["הרב אליהו כהן", "דברי תורה קצרים לפרשת השבוע", ""],
  ["יעקב פרידמן", "טיולים בארץ, בעיקר בצפון", "r"],
  ["שמואל ברגר", "גמ״ח ספרים", ""],
  ["נתנאל אדלר", "", ""],
  ["יוסף חיים", "אוהב בישול לשבת", "p"],
  ["מנחם גולד", "אבא, מורה, רץ חובב", ""],
];
const PEOPLE: PersonVM[] = PL.map(([name, subtitle, k], i) => ({
  userId: `p${i}`,
  name,
  subtitle,
  avatar: k === "p" ? PHOTO("street") : k === "r" ? { uri: null, preset: 3 } : INITIAL,
}));

function Profile({ name, profile, tab = "posts", posts = null, tiles = null, overlay }: { name: string; profile: ProfileVM; tab?: "posts" | "grid"; posts?: ProfilePostsState | null; tiles?: TileVM[] | null; overlay?: ReactNode }) {
  return (
    <Phone name={name} bare>
      <ProfileView statusBar={SB} load={{ phase: "ready", profile }} tab={tab} posts={posts} tiles={tiles} postActions={actions} now={NOW} overlay={overlay} />
    </Phone>
  );
}

/** Lab `.pf-flat .feed`: full-width cards on white, 8px ground between them. */
const FlatFeed = ({ children }: { children: ReactNode[] }) => (
  <View style={{ backgroundColor: theme.colors.surface }}>
    {children.map((c, i) => (
      <View key={i}>
        {i > 0 ? <View style={{ height: POST_SEPARATOR, backgroundColor: theme.colors.background }} /> : null}
        {c}
      </View>
    ))}
  </View>
);

const FeedHome = ({ name, children, overlay }: { name: string; children: ReactNode[]; overlay?: ReactNode }) => (
  <Phone name={name} bare>
    <StatusBarMock />
    <AppBar />
    <ScrollArea>
      <FlatFeed>{children}</FlatFeed>
    </ScrollArea>
    <BottomTabs active="home" onChange={noop} />
    {overlay}
  </Phone>
);

const savedMenu = <PostMenuSheet variant="standard" saved authorName={DAVID.name} onBlock={noop} />;
const block = <BlockConfirmSheet name={DAVID.name} />;

export const SCENES_5A_PROFILE: Record<string, () => ReactElement> = {
  me: () => (
    <Phone name="me" bare>
      <MeView statusBar={SB} me={{ name: ME.name, avatar: ME.avatar, saved: 12, following: 48, followers: 61 }} />
      <BottomTabs active="profile" onChange={noop} />
    </Phone>
  ),
  following: () => (
    <Phone name="following" bare>
      <PeopleView statusBar={SB} kind="following" people={PEOPLE} />
    </Phone>
  ),
  followers: () => (
    <Phone name="followers" bare>
      <PeopleView statusBar={SB} kind="followers" people={[...PEOPLE].reverse()} />
    </Phone>
  ),
  peopleEmpty: () => (
    <Phone name="peopleEmpty" bare>
      <PeopleView statusBar={SB} kind="following" people={[]} />
    </Phone>
  ),
  saved: () => (
    <Phone name="saved" bare>
      <SavedView statusBar={SB} phase="ready" entries={[savedDavid, savedYaakov]} noticeDismissed={[]} actions={actions} now={NOW} />
    </Phone>
  ),
  savedEmpty: () => (
    <Phone name="savedEmpty" bare>
      <SavedView statusBar={SB} phase="ready" entries={[]} noticeDismissed={[]} actions={actions} now={NOW} />
    </Phone>
  ),
  savedMenu: () => (
    <Phone name="savedMenu" bare>
      <SavedView statusBar={SB} phase="ready" entries={[savedDavid]} noticeDismissed={[]} actions={actions} now={NOW} overlay={savedMenu} />
    </Phone>
  ),
  profile: () => <Profile name="profile" profile={DAVID} posts={ready([davidPost])} />,
  profileGrid: () => <Profile name="profileGrid" profile={{ ...DAVID, following: true }} tab="grid" tiles={TILES} />,
  profileOwn: () => <Profile name="profileOwn" profile={ME} posts={ready([ownPost])} />,
  profileFiltered: () => <Profile name="profileFiltered" profile={RACHEL} posts={ready([rachelPost])} />,
  profileEmpty: () => <Profile name="profileEmpty" profile={NETANEL} posts={ready([])} />,
  profileUnavailable: () => (
    <Phone name="profileUnavailable" bare>
      <ProfileView statusBar={SB} load={{ phase: "unavailable" }} tab="posts" posts={null} tiles={null} postActions={actions} now={NOW} />
    </Phone>
  ),
  profileLoading: () => (
    <Phone name="profileLoading" bare>
      <ProfileView statusBar={SB} load={{ phase: "loading" }} tab="posts" posts={null} tiles={null} postActions={actions} now={NOW} />
    </Phone>
  ),
  profileError: () => (
    <Phone name="profileError" bare>
      <ProfileView statusBar={SB} load={{ phase: "error" }} tab="posts" posts={null} tiles={null} postActions={actions} now={NOW} />
    </Phone>
  ),
  profileMenu: () => (
    <Profile
      name="profileMenu"
      profile={DAVID}
      overlay={
        <BottomSheet title={DAVID.name}>
          <SheetRow icon="flag" label={profileCopy.profileMenu.reportUser} />
          <BlockSheetRow name={DAVID.name} />
        </BottomSheet>
      }
    />
  ),
  reportUser: () => (
    <Profile
      name="reportUser"
      profile={DAVID}
      overlay={
        <ReportSheet
          roomy
          value={1}
          title={profileCopy.reportUser.title}
          subtitle={profileCopy.reportUser.subtitle(DAVID.name)}
          categories={profileCopy.reportUser.categories}
        />
      }
    />
  ),
  about: () => (
    <Phone name="about" bare>
      <AboutView
        statusBar={SB}
        load={{ phase: "ready", profile: { ...DAVID, bio: `${DAVID.bio} מי שמחפש ספר מסוים — מוזמן לכתוב לי, אולי יש אצלי עותק מיותר.` } }}
      />
    </Phone>
  ),
  blockConfirm: () => <Profile name="blockConfirm" profile={{ ...DAVID, following: true }} overlay={block} />,
  blockedToast: () => (
    <FeedHome name="blockedToast" overlay={<Toast message={profileCopy.block.toast(DAVID.name)} />}>
      {[<LabCard key="1" post={POSTS[1]!} />, <LabCard key="0" post={POSTS[0]!} />]}
    </FeedHome>
  ),
  postMenuBlock: () => (
    <FeedHome name="postMenuBlock" overlay={<PostMenuSheet variant="standard" authorName="משה רוזנברג" onBlock={noop} />}>
      {[<LabCard key="0" post={POSTS[0]!} />]}
    </FeedHome>
  ),
  commentMenuBlock: () => (
    <Phone name="commentMenuBlock" bare>
      <StatusBarMock />
      <PostTopBar />
      <ScrollArea white>
        <View style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 90, gap: 14, backgroundColor: theme.colors.surface }}>
          <CommentBubble author={{ name: "שמואל ברגר" }} time="לפני שעה" body="יישר כח! מתי החלוקה הבאה?" />
        </View>
      </ScrollArea>
      <CommentMenuSheet own={false} authorName="שמואל ברגר" onBlock={noop} />
    </Phone>
  ),
};
