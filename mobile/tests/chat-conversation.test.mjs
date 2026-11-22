import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const find = (tree, predicate) => {
  if (!tree || typeof tree !== "object") return null;
  if (predicate(tree)) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const found = find(child, predicate);
    if (found) return found;
  }
  return null;
};
test("conversation positions unread before acknowledging visibility, ignores background views, and quote tap navigates to original", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ghc-conversation-"));
  const cells = [],
    effects = [],
    calls = [],
    jumps = [],
    appListeners = [];
  let cursor = 0,
    dirty = true,
    tree;
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const msg = (seq) => ({
    id: String(seq),
    seq,
    body: "Message " + seq,
    author: { id: "bob", name: "Bob" },
    system: false,
    deleted: false,
    reactions: [],
    createdAt: "2026-11-17T00:00:00Z",
  });
  const f = {
    history: {
      opening: true,
      unreadMessage: null,
      data: {
        channel: { id: "event", kind: "event", canPost: true },
        messages: [msg(150)],
        lastRead: 20,
      },
      hasNewer: false,
      refresh: async () => {},
    },
    calls,
    jumps,
    appListeners,
    state(initial) {
      const i = cursor++;
      cells[i] ??= {
        value: typeof initial === "function" ? initial() : initial,
      };
      return [
        cells[i].value,
        (v) => {
          const n = typeof v === "function" ? v(cells[i].value) : v;
          if (!Object.is(n, cells[i].value)) {
            cells[i].value = n;
            dirty = true;
          }
        },
      ];
    },
    ref(v) {
      const i = cursor++;
      cells[i] ??= { current: v };
      return cells[i];
    },
    memo(fn, deps) {
      const i = cursor++;
      if (!same(cells[i]?.deps, deps)) cells[i] = { value: fn, deps };
      return cells[i].value;
    },
    effect(fn, deps) {
      const i = cursor++;
      if (!same(cells[i]?.deps, deps))
        effects.push(() => {
          cells[i]?.cleanup?.();
          cells[i] = { deps, cleanup: fn() };
        });
    },
    refresh: async () => {},
  };
  globalThis.chatConversationFixture = f;
  const g = "globalThis.chatConversationFixture";
  const stubs = {
    react: `export const useCallback=(...a)=>${g}.memo(...a),useRef=(...a)=>${g}.ref(...a),useState=(...a)=>${g}.state(...a),useEffect=(...a)=>${g}.effect(...a);`,
    "react/jsx-runtime": `export const Fragment='fragment';export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
    "react-native": `export const ActivityIndicator='spinner',FlatList='list',Pressable='press',RefreshControl='refresh',ScrollView='scroll',Text='text',TextInput='input',View='view',StyleSheet={create:x=>x,hairlineWidth:1},AppState={currentState:'active',addEventListener:(_,fn)=>{${g}.appListeners.push(fn);return {remove(){}}}};`,
    "expo-router": `export const router={setParams:p=>${g}.jumps.push(p)},Stack={Screen:'screen'},useLocalSearchParams=()=>({id:'event'}),useFocusEffect=fn=>${g}.effect(fn,[fn]);`,
    "expo-crypto": `export const randomUUID=()=>'';`,
    "expo-haptics": `export const impactAsync=async()=>{},ImpactFeedbackStyle={Light:'light'};`,
    "expo-router/react-navigation": `export const useHeaderHeight=()=>60;`,
    "react-native-safe-area-context": `export const SafeAreaView='safe',useSafeAreaInsets=()=>({bottom:0});`,
    "react-native-keyboard-controller": `export const KeyboardAvoidingView='keyboard',useReanimatedKeyboardAnimation=()=>({progress:{value:0}});`,
    "react-native-reanimated": `export default {View:'animated'};export const useAnimatedStyle=f=>f();`,
    "../../components/content-report": `export const ReportDialog="report-dialog";`,
    "../../components/chat-attachments": `export const ChatAttachments='attachments';`,
    "../../components/pin-icon": `export const PinIcon='pin';`,
    "../../components/chat-photo": `export const ChatPhoto='photo',PhotoViewer='viewer';`,
    "../../components/chat-message-text": `export const ChatMessageText='message';`,
    "../../components/popup": `export const Popup='popup';`,
    "../../components/swipe-reply": `export const SwipeReply='swipe';`,
    "../../components/nothing-here": `export const NothingHere='empty';`,
    "../../components/member-avatar": `export const MemberAvatar='avatar';`,
    "../../components/member-profile-link": `export const openMemberProfile=()=>{};`,
    "../../components/ui": `export const Button='button',Icon='icon';`,
    "../../components/forms": `export const ErrorText='error',useAction=()=>({run:async f=>f(),clearError(){},busy:false,error:null});`,
    "../../components/event-confirmation": `export const EventConfirmation='confirm';`,
    "../../data/photos": `export const pickPhotos=async()=>[];`,
    "../../data/photo-files": `export const photoFiles={};`,
    "../../data/chat-store": `export const chatOutbox={},useOutbox=()=>[],readChatDraft=async()=>null,writeChatDraft=async()=>{};`,
    "../../data/chats": `export const useChatHistory=()=>${g}.history,useChats=()=>({refresh:${g}.refresh}),jumpToChatMessage=(...a)=>${g}.jumps.push(a);`,
    "../../data/club-provider": `export const useClub=()=>({member:{id:'alice',name:'Alice'}});`,
    "../../data/supabase": `export const database=()=>({rpc:async(name,args)=>{${g}.calls.push({name,args});return {error:null};}});`,
  };
  try {
    await build({
      entryPoints: [resolve("src/app/chat/[id].tsx")],
      outfile: join(dir, "conversation.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      plugins: [
        {
          name: "native-boundaries",
          setup(b) {
            b.onResolve({ filter: /.*/ }, ({ path }) =>
              path in stubs ? { path, namespace: "stub" } : undefined,
            );
            b.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
              contents: stubs[path],
              loader: "js",
            }));
          },
        },
      ],
    });
    const { default: Conversation } = await import(
      join(dir, "conversation.mjs")
    );
    const root = Conversation();
    const render = () => {
      cursor = 0;
      dirty = false;
      tree = root.type(root.props);
      while (effects.length) effects.shift()();
    };
    const settle = async () => {
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setImmediate(r));
        if (dirty) render();
      }
    };
    const list = () => find(tree, (n) => n.type === "list");
    render();
    await settle();
    list().props.onViewableItemsChanged({
      viewableItems: [{ item: msg(150) }],
    });
    await settle();
    await new Promise((r) => setTimeout(r, 550));
    assert.equal(
      calls.length,
      0,
      "cached latest page must not mark unseen unread backlog as read",
    );
    f.history = {
      ...f.history,
      opening: false,
      unreadMessage: "21",
      hasNewer: true,
      data: {
        ...f.history.data,
        messages: Array.from({ length: 45 }, (_, i) => msg(45 - i)),
      },
    };
    render();
    await settle();
    const dividerRow = list().props.renderItem({ item: msg(21), index: 24 });
    assert.ok(
      find(
        dividerRow,
        (n) => n.type === "text" && n.props.children === "New messages",
      ),
    );
    list().props.onViewableItemsChanged({
      viewableItems: [{ item: msg(21) }, { item: msg(22) }],
    });
    await settle();
    await new Promise((r) => setTimeout(r, 550));
    assert.deepEqual(
      calls,
      [{ name: "chat_mark_read", args: { channel: "event", through_seq: 22 } }],
      "only visible position acknowledged, not all 45 loaded messages",
    );
    appListeners.forEach((fn) => fn("background"));
    await settle();
    list().props.onViewableItemsChanged({ viewableItems: [{ item: msg(30) }] });
    await settle();
    await new Promise((r) => setTimeout(r, 550));
    assert.equal(
      calls.length,
      1,
      "backgrounded app cannot acknowledge newly laid-out rows",
    );
    const reply = {
      ...msg(40),
      reply: {
        id: "5",
        author: { id: "bob", name: "Bob" },
        body: "Original",
        deleted: false,
      },
    };
    const quote = find(
      list().props.renderItem({ item: reply, index: 5 }),
      (n) => n.props?.accessibilityLabel === "Go to original message",
    );
    assert.ok(quote);
    quote.props.onPress();
    assert.deepEqual(jumps, [["event", "5"]]);
  } finally {
    for (const c of cells) c?.cleanup?.();
    delete globalThis.chatConversationFixture;
    await rm(dir, { recursive: true, force: true });
  }
});
