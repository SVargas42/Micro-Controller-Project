import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_desk_mobile/desk_controls.dart';

void main() {
  testWidgets('named Pomodoro submits configured minutes and rounds', (tester) async {
    String? route;
    Map<String, dynamic>? payload;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: FocusControls(
      timerState: 'idle', write: (path, {method = 'POST', body}) async { route = path; payload = body; return true; },
    )))));
    await tester.tap(find.text('Pomodoro'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, 'Task name'), 'Exam preparation');
    await tester.enterText(find.widgetWithText(TextFormField, 'Focus · minutes'), '50');
    await tester.enterText(find.widgetWithText(TextFormField, 'Break · minutes'), '10');
    await tester.enterText(find.widgetWithText(TextFormField, 'Rounds'), '3');
    await tester.ensureVisible(find.text('Start Pomodoro'));
    await tester.tap(find.text('Start Pomodoro'));
    await tester.pumpAndSettle();
    expect(route, '/timer/pomodoro');
    expect(payload, {'label': 'Exam preparation', 'focusSeconds': 3000, 'breakSeconds': 600, 'rounds': 3});
    expect(find.text('10 seconds · test'), findsNothing);
  });

  testWidgets('invalid focus duration is blocked before writing', (tester) async {
    var called = false;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: FocusControls(timerState: 'idle', write: (path, {method = 'POST', body}) async { called = true; return true; }))));
    await tester.enterText(find.widgetWithText(TextFormField, 'Focus · minutes'), '0');
    await tester.tap(find.text('Start timer')); await tester.pumpAndSettle();
    expect(called, false); expect(find.text('Enter 1–120'), findsOneWidget);
  });

  testWidgets('calendar addition preserves private link on failure and clears on success', (tester) async {
    var success = false;
    Map<String, dynamic>? payload;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: CalendarControls(
      calendar: const {'configured': false, 'calendars': [], 'refreshMinutes': 5}, source: 'manual',
      write: (path, {method = 'POST', body}) async { payload = body; return success; },
    )))));
    await tester.enterText(find.widgetWithText(TextFormField, 'Calendar name'), 'Classes');
    await tester.enterText(find.widgetWithText(TextFormField, 'Published Outlook ICS link'), 'https://outlook.office365.com/calendar.ics');
    await tester.ensureVisible(find.text('Add calendar')); await tester.tap(find.text('Add calendar')); await tester.pumpAndSettle();
    expect(payload?['name'], 'Classes');
    expect(tester.widget<TextFormField>(find.widgetWithText(TextFormField, 'Calendar name')).controller!.text, 'Classes');
    success = true;
    await tester.tap(find.text('Add calendar')); await tester.pumpAndSettle();
    expect(tester.widget<TextFormField>(find.widgetWithText(TextFormField, 'Calendar name')).controller!.text, '');
  });

  testWidgets('RGB custom status submits effect and solid fallback', (tester) async {
    Map<String, dynamic>? payload;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: StatusComposer(statuses: const [], write: (path, {method = 'POST', body}) async { payload = body; return true; })))));
    await tester.tap(find.text('Manage custom statuses')); await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Status name'), 'Creative work');
    await tester.tap(find.text('RGB')); await tester.ensureVisible(find.text('Add status')); await tester.tap(find.text('Add status')); await tester.pumpAndSettle();
    expect(payload, {'label': 'Creative work', 'color': '#F59E0B', 'colorEffect': 'rainbow'});
  });
}
