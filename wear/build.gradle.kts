// App do kargo para relógio (Wear OS). Projeto à parte: a pasta android/ é gerada pelo Expo.
buildscript {
  repositories {
    google()
    mavenCentral()
  }
  dependencies {
    classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.3.0")
    classpath("org.jetbrains.kotlin:compose-compiler-gradle-plugin:2.3.0")
  }
}

plugins {
  id("com.android.application") version "9.2.1"
}
apply(plugin = "org.jetbrains.kotlin.plugin.compose")

android {
  namespace = "com.kairos.kargo.relogio"
  compileSdk = 37

  defaultConfig {
    // O mesmo id e a mesma chave do app do celular: sem isso os dois não conversam.
    applicationId = "com.kairos.kargo"
    minSdk = 30
    targetSdk = 36
    // Nunca maior que o do celular: se alguém instalar este APK no celular por engano, ele toma o
    // lugar do kargo, e só com a versão igual dá para reinstalar o certo por cima sem perder os dados.
    versionCode = 1
    versionName = "1.0.0"
  }

  signingConfigs {
    // chave de debug do template do Expo, criada pelo prebuild (ver .github/workflows/apk.yml)
    create("kargo") {
      storeFile = file("../android/app/debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
  }
  buildTypes {
    release { signingConfig = signingConfigs.getByName("kargo") }
  }

  buildFeatures { compose = true }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  lint { checkReleaseBuilds = false }
  testOptions { unitTests.isIncludeAndroidResources = true }
}

tasks.withType<Test>().configureEach {
  systemProperty("roborazzi.test.record", "true")
  systemProperty("robolectric.pixelCopyRenderMode", "hardware")
}

dependencies {
  implementation("androidx.core:core-ktx:1.17.0")
  implementation("androidx.activity:activity-compose:1.12.0")
  implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
  implementation("androidx.wear.compose:compose-foundation:1.7.2")
  implementation("androidx.wear.compose:compose-material3:1.7.2")
  implementation("androidx.wear:wear-ongoing:1.0.0")
  implementation("com.google.android.gms:play-services-wearable:19.0.0")

  testImplementation("junit:junit:4.13.2")
  testImplementation("androidx.test.ext:junit:1.3.0")
  testImplementation("org.robolectric:robolectric:4.16.1")
  testImplementation("io.github.takahirom.roborazzi:roborazzi:1.79.0")
  testImplementation("io.github.takahirom.roborazzi:roborazzi-compose:1.79.0")
}
