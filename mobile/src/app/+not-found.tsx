import { router } from "expo-router";
import { Button, EmptyState, Page, Section } from "../components/ui";

export default function NotFoundScreen() {
  return (
    <Page detail>
      <EmptyState title="404" />
      <Section>
        <Button onPress={() => router.replace("/")}>Back</Button>
      </Section>
    </Page>
  );
}
