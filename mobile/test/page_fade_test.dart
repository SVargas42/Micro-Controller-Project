import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_desk_mobile/page_fade.dart';

void main() {
  testWidgets('navigation fades the title and body together in both directions', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(pageTransitionsTheme: const PageTransitionsTheme(builders: {TargetPlatform.android: DeskPageFade()})),
      home: Builder(builder: (context) => Scaffold(
        appBar: AppBar(title: const Text('Your desk')),
        body: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => Scaffold(appBar: AppBar(title: const Text('My Desk Buddies')), body: const Text('Connected displays')))), child: const Text('Open buddies')),
      )),
    ));
    await tester.tap(find.text('Open buddies'));
    await tester.pump(); await tester.pump(const Duration(milliseconds: 100));
    final heading = find.text('My Desk Buddies');
    final content = find.text('Connected displays');
    final fade = find.ancestor(of: heading, matching: find.byType(FadeTransition)).last;
    expect(find.ancestor(of: content, matching: find.byWidget(tester.widget(fade))), findsOneWidget);
    final opacity = tester.widget<FadeTransition>(fade).opacity.value;
    expect(opacity, greaterThan(0)); expect(opacity, lessThan(1));
    await tester.pumpAndSettle();
    await tester.pageBack(); await tester.pumpAndSettle();
    expect(find.text('Your desk'), findsOneWidget);
  });

  testWidgets('reduced motion skips the page fade', (tester) async {
    const child = Text('Desk content');
    await tester.pumpWidget(Directionality(textDirection: TextDirection.ltr, child: MediaQuery(
      data: const MediaQueryData(disableAnimations: true),
      child: Builder(builder: (context) => const DeskPageFade().buildTransitions<void>(
        MaterialPageRoute<void>(builder: (_) => child), context,
        const AlwaysStoppedAnimation(.5), const AlwaysStoppedAnimation(.5), child,
      )),
    )));
    expect(find.ancestor(of: find.text('Desk content'), matching: find.byType(FadeTransition)), findsNothing);
  });
}
