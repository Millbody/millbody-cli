import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.jar.JarFile;

class VerifyBundle {
    public static void main(String[] args) throws Exception {
        var digest = MessageDigest.getInstance("SHA-256");
        try (var jar = new JarFile(args[0], true)) {
            if (jar.getEntry("base/manifest/AndroidManifest.xml") == null) throw new SecurityException();
            for (var entry : java.util.Collections.list(jar.entries())) {
                if (entry.isDirectory() || entry.getName().matches("(?i)META-INF/(MANIFEST\\.MF|[^/]+\\.(SF|RSA|DSA|EC))")) continue;
                try (var input = jar.getInputStream(entry)) {
                    input.transferTo(OutputStream.nullOutputStream());
                }
                var signers = entry.getCodeSigners();
                if (signers == null || signers.length != 1) throw new SecurityException();
                var certificate = signers[0].getSignerCertPath().getCertificates().get(0);
                if (!HexFormat.of().formatHex(digest.digest(certificate.getEncoded())).equalsIgnoreCase(args[1])) {
                    throw new SecurityException();
                }
            }
        }
    }
}
