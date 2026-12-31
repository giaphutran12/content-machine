// Loaded into Godot on a Mac while it records a film: the recorder never comes to the front,
// shows no Dock icon and opens no visible window, so the person can keep working.
#import <AppKit/AppKit.h>
#import <objc/runtime.h>

static void nothing(id self, SEL _cmd, ...) {}
static BOOL stay_accessory(id self, SEL _cmd, NSApplicationActivationPolicy policy) { return YES; }

static void swap(Class type, SEL name, IMP with) {
	Method method = class_getInstanceMethod(type, name);
	if (method) method_setImplementation(method, with);
}

__attribute__((constructor)) static void stay_back(void) {
	Class app = [NSApplication class], window = [NSWindow class];
	[[NSApplication sharedApplication] setActivationPolicy:NSApplicationActivationPolicyAccessory];
	swap(app, @selector(setActivationPolicy:), (IMP)stay_accessory);
	swap(app, @selector(activateIgnoringOtherApps:), (IMP)nothing);
	swap(app, @selector(activate), (IMP)nothing);
	swap(window, @selector(makeKeyAndOrderFront:), (IMP)nothing);
	swap(window, @selector(orderFront:), (IMP)nothing);
	swap(window, @selector(orderFrontRegardless), (IMP)nothing);
}
