plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.quenqserver.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.quenqserver.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 6
        versionName = "1.5"

        // URL que se muestra como ejemplo al pedir la IP la primera vez.
        // En el propio móvil se puede cambiar sin recompilar (menú de la app).
        buildConfigField(
            "String",
            "DEFAULT_SERVER_URL",
            "\"http://192.168.1.42:3000/play\""
        )
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = false
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    // Sin dependencias externas: solo framework de Android (WebView del sistema).
}
