import { Link, Text, VStack, HStack, Spacer } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';
import { PlatformColor } from 'react-native';

/** The Today widget: due and overdue tasks, the next reminder, and a way to start a note. Only numbers and a time are shown, never note text. */
const Today = (props: { dueToday: number; overdue: number; nextReminder: string; notes: number }) => {
  'widget';
  return (
    <VStack alignment="leading" spacing={4} modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget'), padding({ all: 4 })]}>
      <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle(PlatformColor('label'))]}>Notecary</Text>
      <Text modifiers={[font({ size: 13 }), foregroundStyle(PlatformColor('label'))]}>{`Due today: ${props.dueToday}`}</Text>
      {props.overdue > 0 ? <Text modifiers={[font({ size: 13 }), foregroundStyle(PlatformColor('systemRed'))]}>{`Overdue: ${props.overdue}`}</Text> : <Spacer />}
      {props.nextReminder ? <Text modifiers={[font({ size: 12 }), foregroundStyle(PlatformColor('secondaryLabel'))]}>{`Next reminder: ${props.nextReminder}`}</Text> : <Spacer />}
      <HStack spacing={12}>
        <Link label="New note" destination="notecary://new" />
        <Link label="Tasks" destination="notecary://tasks" />
      </HStack>
    </VStack>
  );
};
export default createWidget('NotecaryToday', Today, { dueToday: 0, overdue: 0, nextReminder: '', notes: 0 });
