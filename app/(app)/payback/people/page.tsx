import { db, schema } from "@/lib/db";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/session";
import { canPick, loadPeople, toOption } from "@/lib/split";
import { isContact } from "@/lib/split/shares";
import { PeopleControls } from "./PeopleControls";

export const metadata = { title: "People" };

export default async function PeoplePage() {
  const user = await requireUser();
  const [people, groups] = await Promise.all([loadPeople(), db.select({ id: schema.settleGroups.id, name: schema.settleGroups.name }).from(schema.settleGroups)]);
  const all = [...people.values()];
  const visible = all.filter((p) => canPick(p, user.id)).map(toOption);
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
      </PageBody>
    </>
  );
}
