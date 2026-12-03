import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_desk_mobile/buddy_tile.dart';

Map<String, dynamic> buddy({bool removed = false}) => {
      'name': 'School desk',
      'device_uuid': '550e8400-e29b-41d4-a716-446655440000',
      'expires_at': DateTime.now().add(const Duration(days: 1)).millisecondsSinceEpoch,
      'last_seen': null,
      'revoked_at': removed ? 123 : null,
      'online': true,
    };

void main() {
  test('Buddy ID comes from the permanent UUID, not an unrelated label', () {
    final value = buddy()..['device_label'] = 'wrong-id';
    expect(buddyUuidSuffix(value), '55440000');
    expect(buddyUuidSuffix({'device_uuid': null}), 'Unavailable');
  });

  testWidgets('small screens show the suffix and usable management controls',
      (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    var renamed = false, removed = false;
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: BuddyTile(
                buddy: buddy(),
                onRename: () => renamed = true,
                onRemove: () => removed = true))));
    expect(find.text('Buddy ID · 55440000'), findsOneWidget);
    expect(find.text('Online'), findsOneWidget);
    expect(find.text('550e8400-e29b-41d4-a716-446655440000'), findsNothing);
    await tester.tap(find.text('Rename buddy'));
    await tester.tap(find.text('Remove buddy'));
    expect(renamed, isTrue);
    expect(removed, isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets('removed buddy retains identity without active-access controls',
      (tester) async {
    var recovered = false;
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: BuddyTile(buddy: buddy(removed: true),onRecover:()=>recovered=true))));
    expect(find.text('Buddy ID · 55440000'), findsOneWidget);
    expect(find.text('Removed · access revoked'), findsOneWidget);
    expect(find.text('Rename buddy'), findsNothing);
    expect(find.text('Remove buddy'), findsNothing);
    await tester.tap(find.text('Allow re-pairing'));
    expect(recovered,isTrue);
  });
}
