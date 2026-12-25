import { db, schema } from "@/lib/db";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/session";
import { canPick, coverOf, loadPeople, toOption } from "@/lib/split";
import { choices, covers } from "@/lib/split/choices";
import { isContact, userWho } from "@/lib/split/shares";
import { CoverSetting, PeopleControls } from "./PeopleControls";

export const metadata = { title: "People" };

export default async function PeoplePage() {
  const user = await requireUser();
  const [people, groups] = await Promise.all([loadPeople(), db.select({ id: schema.settleGroups.id, name: schema.settleGroups.name }).from(schema.settleGroups)]);
  const all = [...people.values()];
  const visible = all.filter((p) => canPick(p, user.id)).map(toOption);
  const me = userWho(user.id);
  const couldCover = user.role === "viewer" ? [] : covers(choices(visible, me), visible, me);
  return (
    <>
      <PageHeader title="People" back={{ href: "/payback", label: "Paying back" }} />
      <PageBody narrow className="space-y-6">
        <PeopleControls
          editable={user.role !== "viewer"}
          contacts={visible.filter((p) => isContact(p.who))}
          users={visible.filter((p) => !isContact(p.who))}
          groups={groups.map((g) => ({ ...g, members: all.filter((p) => p.groupId === g.id).map(toOption) }))}
        />
        {couldCover.length > 0 && <CoverSetting value={coverOf(user.id, people)?.key ?? null} options={couldCover} />}
      </PageBody>
    </>
  );
}
