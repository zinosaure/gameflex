//go:build linux && !android

package gl_context

// UN ÉCRAN D'EMPRUNT POUR GLEW (`#1061`). PPSSPP charge ses fonctions OpenGL par GLEW, qui veut d'abord un écran X11 et la version de
// GLX qu'il parle. Ce moteur dessine sans écran (EGL) : « glewInit() failed », puis le cœur tombait en créant ses shaders, et la PSP
// rendait en logiciel, 480x272 agrandi. GLEW ne se sert de cet écran pour rien d'autre : ces trois fonctions, que le cœur trouve dans le
// programme avant celles de libGL, lui en montrent un. Toute autre demande va à la vraie bibliothèque.

/*
#cgo linux,!android LDFLAGS: -ldl
#include <dlfcn.h>
#include <stddef.h>
#include <string.h>

static void *borrowed_display(void) {
    static int display;
    return &display;
}

static void *glx_function(const char *name) {
    static void *(*real)(const char *);

    if (strcmp(name, "glXGetCurrentDisplay") == 0) return (void *)borrowed_display;
    if (!real) {
        void *library = dlopen("libGL.so.1", RTLD_LAZY | RTLD_LOCAL);
        if (library) real = (void *(*)(const char *))dlsym(library, "glXGetProcAddressARB");
    }

    return real ? real(name) : NULL;
}

static const char *no_extension(void) { return ""; }
*/
import "C"
import "unsafe"

//export glXGetProcAddressARB
func glXGetProcAddressARB(name *C.char) unsafe.Pointer {
	return C.glx_function(name)
}

//export glXQueryVersion
func glXQueryVersion(display unsafe.Pointer, major, minor *C.int) C.int {
	*major, *minor = 1, 4

	return 1
}

//export glXGetClientString
func glXGetClientString(display unsafe.Pointer, name C.int) *C.char {
	return C.no_extension()
}
