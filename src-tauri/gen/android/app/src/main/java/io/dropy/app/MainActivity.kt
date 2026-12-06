package io.dropy.app

import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android 7–16 use INTERNET for LAN sockets. Android 17 adds a runtime grant.
    if (Build.VERSION.SDK_INT >= 37 &&
        checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK") != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(arrayOf("android.permission.ACCESS_LOCAL_NETWORK"), 1)
    }
  }
}
