import 'package:material_ui/material_ui.dart';

/// Fade each complete screen, including its title, in both directions.
class DeskPageFade extends PageTransitionsBuilder {
  const DeskPageFade();

  @override
  Widget buildTransitions<T>(PageRoute<T> route, BuildContext context,
      Animation<double> animation, Animation<double> secondaryAnimation,
      Widget child) {
    if (MediaQuery.disableAnimationsOf(context)) return child;
    return FadeTransition(
      opacity: animation.drive(CurveTween(curve: Curves.easeOut)),
      child: FadeTransition(
        opacity: secondaryAnimation.drive(Tween<double>(begin: 1, end: 0)
            .chain(CurveTween(curve: Curves.easeOut))),
        child: child,
      ),
    );
  }
}
